import { isSessionEventAuthorizationError } from '../services/sessionHTTP';
import { useNotification } from '@floegence/floe-webapp-core';
import { Button } from '@floegence/floe-webapp-core/ui';
import { uniqueTerminalMembers } from '../widgets/terminalWidgetViews';
import { ConfirmDialog } from '../primitives/EnvAppModal';
import {
  createDefaultWorkbenchState,
  sanitizeWorkbenchState,
  type WorkbenchCanvasWidgetPlacement,
  type WorkbenchContextMenuItem,
  type WorkbenchDockAction,
  type WorkbenchDockCustomization,
  type WorkbenchExternalDockDragController,
  type WorkbenchHostDockItem,
  type WorkbenchDockItemActivation,
  type WorkbenchState,
  type WorkbenchWidgetDefinition,
  type WorkbenchWidgetItem,
  type WorkbenchWidgetType,
} from '@floegence/floe-webapp-core/workbench';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import type { TerminalSessionInfo } from '../protocol/redeven_v1/sdk/terminal';
import { LayoutDashboard, Maximize, Minus } from '@floegence/floe-webapp-core/icons';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { batch, createEffect, createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';

import { basenameFromAbsolutePath, normalizeAbsolutePath } from '../utils/askFlowerPath';
import { canLaunchProcess } from '../utils/permission';
import { envWidgetTypeForSurface, type EnvWorkbenchHandoffAnchor } from '../envViewMode';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import type { PluginSurfaceLaunchTarget } from '../plugins/pluginTypes';
import { isDesktopStateStorageAvailable, readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import { useTerminalSessionCatalog } from '../services/terminalSessionCatalog';
import { createUIPresentationEventRecorder } from '../services/uiPresentationTransactions';
import { resolveEnvAppStorageBinding } from '../services/uiPersistence';
import { readWorkbenchLocalPreferences, subscribeWorkbenchLocalPreferences, writeWorkbenchLocalPreferences } from '../services/workbenchLocalPreferences';
import {
  DEFAULT_TERMINAL_FONT_FAMILY_ID,
  DEFAULT_TERMINAL_FONT_SIZE,
  normalizeTerminalFontFamilyId,
  normalizeTerminalFontSize,
} from '../services/terminalGeometry';
import {
  closeWorkbenchTerminalWidgetSessions,
  moveWorkbenchTerminalSession,
  connectWorkbenchLayoutEventStream,
  createWorkbenchTerminalSession,
  deleteWorkbenchTerminalSession,
  getWorkbenchLayoutSnapshot,
  openWorkbenchPreview,
  openWorkbenchGitDiff,
  openWorkbenchPlugin,
  putWorkbenchLayout,
  putWorkbenchWidgetState,
  WorkbenchLayoutConflictError,
  WorkbenchWidgetStateConflictError,
} from '../services/workbenchLayoutApi';
import {
  RedevenWorkbenchSurface,
  type RedevenWorkbenchContextMenuItemsResolver,
  type RedevenWorkbenchSurfaceApi,
} from './surface/RedevenWorkbenchSurface';
import {
  localizedRedevenWorkbenchWidgets,
  redevenWorkbenchWidgets,
  redevenWorkbenchFilterBarWidgetTypes,
  redevenWorkbenchInitialCanvasWidgetTypes,
} from './redevenWorkbenchWidgets';
import { arrangeWorkbenchWidgetsByType, resolveFreeWorkbenchWidgetOrigin } from './workbenchAutoArrange';
import { mergeWorkbenchLayoutChanges } from './workbenchLayoutMerge';
import { createRedevenWorkbenchInitialLayout } from './workbenchInitialCanvas';
import {
  EnvWorkbenchInstancesContext,
  type EnvWorkbenchInstancesContextValue,
} from './EnvWorkbenchInstancesContext';
import {
  WorkbenchPluginSurfaceContext,
  type WorkbenchPluginSurfaceContextValue,
  type WorkbenchPluginSurfaceController,
} from './WorkbenchPluginSurfaceContext';
import {
  buildWorkbenchFileBrowserTitle,
  buildWorkbenchFilePreviewTitle,
  isRedevenWorkbenchMultiInstanceWidgetType,
  pickLatestWorkbenchWidget,
  reconcileWorkbenchInstanceState,
  sanitizeWorkbenchInstanceState,
  type RedevenWorkbenchInstanceState,
  type RedevenWorkbenchTerminalGeometryPreferences,
  type RedevenWorkbenchTerminalPanelState,
  type WorkbenchOpenFileBrowserRequest,
  type WorkbenchOpenFilePreviewRequest,
  type WorkbenchOpenTerminalRequest,
} from './workbenchInstanceState';
import {
  recordWorkbenchFocus,
  resolveWorkbenchFocusFallback,
} from './workbenchFocusHistory';
import {
  createWorkbenchTerminalVisualCoordinator,
  type WorkbenchTerminalInteractionKind,
} from './workbenchTerminalVisualCoordinator';
import {
  createEmptyRuntimeWorkbenchLayoutSnapshot,
  derivePersistedWorkbenchLocalState,
  extractRuntimeWorkbenchLayoutFromSurfaceState,
  projectWorkbenchStateFromRuntimeLayout,
  REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
  runtimeWorkbenchLayoutIsPristine,
  runtimeWorkbenchSharedLayoutEqual,
  runtimeWorkbenchWidgetStateById,
  runtimeWorkbenchWidgetStateDataEqual,
  runtimeWorkbenchWidgetStatesEqual,
  samePersistedWorkbenchLocalState,
  type PersistedWorkbenchLocalState,
  type RuntimeWorkbenchLayoutSnapshot,
  type RuntimeWorkbenchOpenPreviewStrategy,
  type RuntimeWorkbenchPreviewItem,
  type RuntimeWorkbenchTerminalSessionInfo,
  type RuntimeWorkbenchWidgetState,
  type RuntimeWorkbenchWidgetStateData,
} from './runtimeWorkbenchLayout';
import { ActivityPageLoading } from '../primitives/ActivityPageLoading';
import {
  subscribeWorkbenchRenderTransactions,
  type WorkbenchRenderTransactionReason,
} from './workbenchRenderBoundary';

const WORKBENCH_PERSIST_DELAY_MS = 120;
const WORKBENCH_LAYOUT_FLUSH_DELAY_MS = 160;
const WORKBENCH_LAYOUT_FAST_FLUSH_DELAY_MS = 16;
const WORKBENCH_WIDGET_VISIBLE_MIN_PX = 24;

type WorkbenchViewportActivationPolicy = 'preserve' | 'center';

type WorkbenchTerminalMutationFence = Readonly<{
  envId: string;
  connectionEpoch: number;
  protocolClient: object | null;
}>;

type WorkbenchActivationWidgetSnapshot = Readonly<{
  created: boolean;
  visibleBeforeActivation: boolean;
  requestedEnsureVisible: boolean;
  requestedCenterViewport: boolean | undefined;
  hasAnchorPoint: boolean;
}>;

function workbenchWidgetTypeFromMenuID(id: string, prefix: 'add' | 'goto'): WorkbenchWidgetType | null {
  const expectedPrefix = `${prefix}-`;
  return id.startsWith(expectedPrefix)
    ? id.slice(expectedPrefix.length) as WorkbenchWidgetType
    : null;
}

function fallbackWorkbenchContextMenuSubject(label: string, prefix: 'Add ' | 'Go to '): string {
  return label.startsWith(prefix) ? label.slice(prefix.length) : label;
}

function isFinitePositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isWorkbenchWidgetProjectedVisible(
  widget: WorkbenchWidgetItem,
  viewport: WorkbenchState['viewport'],
  frameSize: { width: number; height: number },
): boolean {
  if (!isFinitePositiveNumber(frameSize.width) || !isFinitePositiveNumber(frameSize.height)) {
    return false;
  }
  const scale = isFinitePositiveNumber(viewport.scale) ? viewport.scale : 1;
  const widgetLeft = viewport.x + (widget.x * scale);
  const widgetTop = viewport.y + (widget.y * scale);
  const widgetRight = widgetLeft + (widget.width * scale);
  const widgetBottom = widgetTop + (widget.height * scale);
  const visibleWidth = Math.min(widgetRight, frameSize.width) - Math.max(widgetLeft, 0);
  const visibleHeight = Math.min(widgetBottom, frameSize.height) - Math.max(widgetTop, 0);
  return visibleWidth >= WORKBENCH_WIDGET_VISIBLE_MIN_PX && visibleHeight >= WORKBENCH_WIDGET_VISIBLE_MIN_PX;
}

function resolveWorkbenchActivationViewportPolicy(
  snapshot: WorkbenchActivationWidgetSnapshot,
): WorkbenchViewportActivationPolicy {
  if (snapshot.requestedCenterViewport === false) {
    return 'preserve';
  }
  if (snapshot.hasAnchorPoint) {
    return 'preserve';
  }
  if (!snapshot.requestedEnsureVisible && snapshot.requestedCenterViewport !== true) {
    return 'preserve';
  }
  if (snapshot.visibleBeforeActivation) {
    return 'preserve';
  }
  if (snapshot.created) {
    return 'center';
  }
  return 'center';
}
const WORKBENCH_LAYOUT_RECONNECT_DELAY_MS = 900;
const WORKBENCH_LAYOUT_VISUAL_SETTLE_MS = 90;
const WORKBENCH_RENDER_TRANSACTION_FRAME_COUNT = 1;
const WORKBENCH_WIDGET_CLOSE_DEFER_MS = 48;
const WORKBENCH_MIN_SCALE_EPSILON = 0.0001;
const WORKBENCH_SCALE_ANIMATION_DURATION_MS = 180;
const WORKBENCH_HUD_SHORTCUT_GROUP_CLASS = 'redeven-workbench-hud-shortcuts ml-1 flex h-7 items-center gap-1 border-l border-border/50 pl-2';
const WORKBENCH_HUD_SHORTCUT_BUTTON_BASE_CLASS = 'redeven-workbench-hud-shortcut border shadow-sm';
const WORKBENCH_HUD_MINIMIZE_BUTTON_CLASS = `${WORKBENCH_HUD_SHORTCUT_BUTTON_BASE_CLASS} border-warning/30 bg-warning/10 text-warning hover:border-warning/50 hover:bg-warning/20 hover:text-warning`;
const WORKBENCH_HUD_MAXIMIZE_BUTTON_CLASS = `${WORKBENCH_HUD_SHORTCUT_BUTTON_BASE_CLASS} border-success/30 bg-success/10 text-success hover:border-success/50 hover:bg-success/20 hover:text-success`;
const EMPTY_TERMINAL_PANEL_STATE: RedevenWorkbenchTerminalPanelState = {
  sessionIds: [],
  activeSessionId: null,
};
const DEFAULT_TERMINAL_GEOMETRY_PREFERENCES: RedevenWorkbenchTerminalGeometryPreferences = {
  fontSize: DEFAULT_TERMINAL_FONT_SIZE,
  fontFamilyId: DEFAULT_TERMINAL_FONT_FAMILY_ID,
};

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeRuntimeTerminalTimestamp(value: unknown): number {
  const timestamp = Number(value ?? 0);
  return Number.isFinite(timestamp) && timestamp > 0 ? Math.trunc(timestamp) : 0;
}

function normalizeRuntimeTerminalSessionInfo(session: RuntimeWorkbenchTerminalSessionInfo): TerminalSessionInfo | null {
  const id = compact(session.id);
  const groupId = compact(session.group_id);
  if (!id || !groupId) return null;
  return {
    id,
    groupId,
    name: compact(session.name),
    workingDir: normalizeAbsolutePath(session.working_dir),
    ...(session.conversation ? {conversation: session.conversation} : {}),
    ...(session.custom_title ? {customTitle: session.custom_title} : {}),
    createdAtMs: normalizeRuntimeTerminalTimestamp(session.created_at_ms),
    lastActiveAtMs: normalizeRuntimeTerminalTimestamp(session.last_active_at_ms),
    isActive: Boolean(session.is_active),
    foregroundCommand: {
      phase: session.foreground_command.phase,
      displayName: session.foreground_command.display_name,
      revision: session.foreground_command.revision,
      updatedAtMs: session.foreground_command.updated_at_ms,
    },
    outputActivity: {
      phase: session.output_activity?.phase ?? 'unknown',
      revision: session.output_activity?.revision ?? 0,
      updatedAtMs: session.output_activity?.updated_at_ms ?? 0,
    },
  };
}

function scaleAtMinimum(scale: number): boolean {
  return Math.abs(scale - REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE) <= WORKBENCH_MIN_SCALE_EPSILON;
}

function workbenchViewportChanged(
  previous: WorkbenchState['viewport'],
  next: WorkbenchState['viewport'],
): boolean {
  return Math.abs(Number(previous.x) - Number(next.x)) > WORKBENCH_MIN_SCALE_EPSILON
    || Math.abs(Number(previous.y) - Number(next.y)) > WORKBENCH_MIN_SCALE_EPSILON
    || Math.abs(Number(previous.scale) - Number(next.scale)) > WORKBENCH_MIN_SCALE_EPSILON;
}

function viewportForCenteredScale(
  viewport: WorkbenchState['viewport'],
  targetScale: number,
  frameSize: Readonly<{ width: number; height: number }>,
): WorkbenchState['viewport'] {
  const frameWidth = Number(frameSize.width);
  const frameHeight = Number(frameSize.height);
  const currentScale = Number(viewport.scale);
  if (!Number.isFinite(frameWidth) || frameWidth <= 0 || !Number.isFinite(frameHeight) || frameHeight <= 0 || !Number.isFinite(currentScale) || Math.abs(currentScale) <= WORKBENCH_MIN_SCALE_EPSILON) {
    return {
      ...viewport,
      scale: targetScale,
    };
  }

  const frameCenterX = frameWidth / 2;
  const frameCenterY = frameHeight / 2;
  const centerWorldX = (frameCenterX - Number(viewport.x)) / currentScale;
  const centerWorldY = (frameCenterY - Number(viewport.y)) / currentScale;
  return {
    x: frameCenterX - centerWorldX * targetScale,
    y: frameCenterY - centerWorldY * targetScale,
    scale: targetScale,
  };
}

function resolveViewportWorldCenter(
  viewport: WorkbenchState['viewport'],
  frameSize: Readonly<{ width: number; height: number }>,
): { x: number; y: number } | null {
  const frameWidth = Number(frameSize.width);
  const frameHeight = Number(frameSize.height);
  const scale = Number(viewport.scale);
  if (!Number.isFinite(frameWidth) || frameWidth <= 0 || !Number.isFinite(frameHeight) || frameHeight <= 0 || !Number.isFinite(scale) || Math.abs(scale) <= WORKBENCH_MIN_SCALE_EPSILON) {
    return null;
  }
  return {
    x: (frameWidth / 2 - Number(viewport.x)) / scale,
    y: (frameHeight / 2 - Number(viewport.y)) / scale,
  };
}
function easeOutCubic(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - ((1 - clamped) ** 3);
}

function eventTargetUsesTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const interactiveTextTarget = target.closest('textarea, [contenteditable], [role="textbox"]');
  if (interactiveTextTarget) {
    return true;
  }
  const input = target.closest('input, select');
  if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) {
    return false;
  }
  if (input instanceof HTMLSelectElement) {
    return true;
  }
  const nonTextInputTypes = new Set([
    'button',
    'checkbox',
    'color',
    'file',
    'hidden',
    'image',
    'radio',
    'range',
    'reset',
    'submit',
  ]);
  return !nonTextInputTypes.has(String(input.type || '').toLowerCase());
}

function RedevenWorkbenchHudActions(props: {
  mount: () => HTMLDivElement | null;
  selectedWidget: () => WorkbenchState['widgets'][number] | null;
  onMinimizeCanvasScale: () => void;
  onFitSelectedWidget: () => void;
}) {
  const i18n = useI18n();
  return (
    <Show when={props.mount()}>
      {(mount) => (
        <Portal mount={mount()}>
          <div class={WORKBENCH_HUD_SHORTCUT_GROUP_CLASS}>
            <button
              type="button"
              class={`workbench-hud__button ${WORKBENCH_HUD_MINIMIZE_BUTTON_CLASS}`}
              aria-label={i18n.t('workbench.hud.scaleCanvasToMinimum')}
              title={i18n.t('workbench.hud.scaleCanvasToMinimum')}
              data-floe-canvas-interactive="true"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => props.onMinimizeCanvasScale()}
            >
              <Minus class="w-3.5 h-3.5" />
            </button>
            <Show when={props.selectedWidget()}>
              <button
                type="button"
                class={`workbench-hud__button ${WORKBENCH_HUD_MAXIMIZE_BUTTON_CLASS}`}
                aria-label={i18n.t('workbench.hud.fitSelectedWidgetToViewport')}
                title={i18n.t('workbench.hud.fitSelectedWidgetToViewport')}
                data-floe-canvas-interactive="true"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => props.onFitSelectedWidget()}
              >
                <Maximize class="w-3.5 h-3.5" />
              </button>
            </Show>
          </div>
        </Portal>
      )}
    </Show>
  );
}

function shouldTrackSurfaceOwnerHandoff(previous: WorkbenchState, next: WorkbenchState): boolean {
  const nextSelectedWidgetId = compact(next.selectedWidgetId);
  if (!nextSelectedWidgetId || nextSelectedWidgetId === compact(previous.selectedWidgetId)) {
    return false;
  }
  return next.widgets.some((widget) => widget.id === nextSelectedWidgetId);
}

function requestPostInteractionFrame(callback: () => void): void {
  queueMicrotask(() => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => callback());
      return;
    }
    globalThis.setTimeout(() => callback(), 0);
  });
}

function requestWorkbenchRenderFrame(callback: () => void): number {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    return window.requestAnimationFrame(callback);
  }
  return globalThis.setTimeout(callback, 16) as unknown as number;
}

function cancelWorkbenchRenderFrame(handle: number): void {
  if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(handle);
    return;
  }
  globalThis.clearTimeout(handle);
}

function escapeWorkbenchWidgetIdSelectorValue(value: string): string {
  const escape = globalThis.CSS?.escape;
  return typeof escape === 'function' ? escape(value) : value.replace(/["\\]/g, '\\$&');
}

function shouldReplaceBufferedSnapshot(
  previous: RuntimeWorkbenchLayoutSnapshot | null,
  next: RuntimeWorkbenchLayoutSnapshot,
): boolean {
  if (!previous) {
    return true;
  }
  return next.seq > previous.seq || (next.seq === previous.seq && next.revision >= previous.revision);
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
}

function sameTerminalPanelState(
  left: RedevenWorkbenchTerminalPanelState,
  right: RedevenWorkbenchTerminalPanelState,
): boolean {
  return left.activeSessionId === right.activeSessionId
    && sameStringArray(left.sessionIds, right.sessionIds);
}

function normalizeWorkbenchTerminalGeometryPreferences(
  value: Partial<RedevenWorkbenchTerminalGeometryPreferences> | null | undefined,
): RedevenWorkbenchTerminalGeometryPreferences {
  return {
    fontSize: normalizeTerminalFontSize(value?.fontSize),
    fontFamilyId: normalizeTerminalFontFamilyId(value?.fontFamilyId),
  };
}

function sameTerminalGeometryPreferences(
  left: RedevenWorkbenchTerminalGeometryPreferences,
  right: RedevenWorkbenchTerminalGeometryPreferences,
): boolean {
  return left.fontSize === right.fontSize && left.fontFamilyId === right.fontFamilyId;
}

function samePreviewItem(left: FileItem | null | undefined, right: FileItem | null | undefined): boolean {
  if (!left || !right) {
    return left === right;
  }
  return left.path === right.path
    && left.name === right.name
    && left.type === right.type
    && left.id === right.id
    && left.size === right.size;
}

function sameInstanceState(
  left: RedevenWorkbenchInstanceState,
  right: RedevenWorkbenchInstanceState,
): boolean {
  const leftLatest = Object.entries(left.latestWidgetIdByType);
  const rightLatest = Object.entries(right.latestWidgetIdByType);
  if (leftLatest.length !== rightLatest.length) {
    return false;
  }
  for (const [type, widgetId] of leftLatest) {
    if (right.latestWidgetIdByType[type] !== widgetId) {
      return false;
    }
  }

  const leftPanels = Object.entries(left.terminalPanelsByWidgetId);
  const rightPanels = Object.entries(right.terminalPanelsByWidgetId);
  if (leftPanels.length !== rightPanels.length) {
    return false;
  }
  for (const [widgetId, panelState] of leftPanels) {
    const other = right.terminalPanelsByWidgetId[widgetId];
    if (!other || !sameTerminalPanelState(panelState, other)) {
      return false;
    }
  }

  const leftPreviewItems = Object.entries(left.previewItemsByWidgetId);
  const rightPreviewItems = Object.entries(right.previewItemsByWidgetId);
  if (leftPreviewItems.length !== rightPreviewItems.length) {
    return false;
  }
  for (const [widgetId, item] of leftPreviewItems) {
    if (!samePreviewItem(item, right.previewItemsByWidgetId[widgetId])) {
      return false;
    }
  }

  return true;
}

function sameWidgetPlacement(
  left: readonly WorkbenchState['widgets'][number][],
  right: readonly WorkbenchState['widgets'][number][],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((widget, index) => {
    const other = right[index];
    return widget.id === other.id
      && widget.x === other.x
      && widget.y === other.y
      && widget.width === other.width
      && widget.height === other.height;
  });
}

function runtimeSharedObjectCount(snapshot: Partial<RuntimeWorkbenchLayoutSnapshot>): number {
  return (snapshot.widgets ?? []).length
    + (snapshot.sticky_notes ?? []).length
    + (snapshot.annotations ?? []).length
    + (snapshot.background_layers ?? []).length;
}

function filterRequestRecordByWidgetIds<T extends { widgetId: string }>(
  requests: Record<string, T>,
  widgetIds: ReadonlySet<string>,
): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = {};
  for (const [widgetId, request] of Object.entries(requests)) {
    if (!widgetIds.has(widgetId)) {
      changed = true;
      continue;
    }
    next[widgetId] = request;
  }
  return changed ? next : requests;
}

function filterGuardRecordByWidgetIds(
  guards: Record<string, () => boolean>,
  widgetIds: ReadonlySet<string>,
): Record<string, () => boolean> {
  let changed = false;
  const next: Record<string, () => boolean> = {};
  for (const [widgetId, guard] of Object.entries(guards)) {
    if (!widgetIds.has(widgetId)) {
      changed = true;
      continue;
    }
    next[widgetId] = guard;
  }
  return changed ? next : guards;
}

function filterStringRecordByWidgetIds(
  values: Record<string, string>,
  widgetIds: ReadonlySet<string>,
): Record<string, string> {
  let changed = false;
  const next: Record<string, string> = {};
  for (const [widgetId, value] of Object.entries(values)) {
    if (!widgetIds.has(widgetId)) {
      changed = true;
      continue;
    }
    next[widgetId] = value;
  }
  return changed ? next : values;
}

function filterNumberRecordByWidgetIds(
  values: Record<string, number>,
  widgetIds: ReadonlySet<string>,
): Record<string, number> {
  let changed = false;
  const next: Record<string, number> = {};
  for (const [widgetId, value] of Object.entries(values)) {
    if (!widgetIds.has(widgetId)) {
      changed = true;
      continue;
    }
    next[widgetId] = value;
  }
  return changed ? next : values;
}

function filterPreviewItemRecordByWidgetIds(
  values: Record<string, RuntimeWorkbenchPreviewItem>,
  widgetIds: ReadonlySet<string>,
): Record<string, RuntimeWorkbenchPreviewItem> {
  let changed = false;
  const next: Record<string, RuntimeWorkbenchPreviewItem> = {};
  for (const [widgetId, value] of Object.entries(values)) {
    if (!widgetIds.has(widgetId)) {
      changed = true;
      continue;
    }
    next[widgetId] = value;
  }
  return changed ? next : values;
}

function filterStringSetByWidgetIds(values: ReadonlySet<string>, widgetIds: ReadonlySet<string>): ReadonlySet<string> {
  let changed = false;
  const next = new Set<string>();
  for (const value of values) {
    if (!widgetIds.has(value)) {
      changed = true;
      continue;
    }
    next.add(value);
  }
  return changed ? next : values;
}

function runtimePreviewItemToFileItem(item: RuntimeWorkbenchPreviewItem, fallbackName: string): FileItem {
  return {
    id: compact(item.id) || item.path,
    type: 'file',
    path: item.path,
    name: compact(item.name) || basenameFromAbsolutePath(item.path) || fallbackName,
    ...(typeof item.size === 'number' ? { size: item.size } : {}),
  };
}

function fileItemToRuntimePreviewItem(item: FileItem, fallbackName: string): RuntimeWorkbenchPreviewItem {
  return {
    id: compact(item.id) || item.path,
    type: 'file',
    path: item.path,
    name: compact(item.name) || basenameFromAbsolutePath(item.path) || fallbackName,
    ...(typeof item.size === 'number' ? { size: item.size } : {}),
  };
}

function createWorkbenchStateFromLocalState(
  localState: PersistedWorkbenchLocalState,
  widgetDefinitions: readonly WorkbenchWidgetDefinition[],
): WorkbenchState {
  const defaultState = createDefaultWorkbenchState(widgetDefinitions);
  return sanitizeWorkbenchState(
    {
      ...defaultState,
      locked: localState.locked,
      filters: defaultState.filters,
      theme: localState.theme,
      mode: localState.mode,
      activeTool: localState.activeTool,
    },
    {
      widgetDefinitions,
      createFallbackState: () => createDefaultWorkbenchState(widgetDefinitions),
    },
  );
}

function readPersistedWorkbenchInstanceState(
  storageKey: string,
  workbenchState: WorkbenchState,
): RedevenWorkbenchInstanceState {
  return sanitizeWorkbenchInstanceState(
    readUIStorageJSON(storageKey, null),
    workbenchState.widgets,
  );
}

function waitForAbortOrTimeout(signal: AbortSignal, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(resolve, timeoutMs);
    signal.addEventListener('abort', () => {
      globalThis.clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

export type EnvWorkbenchPageProps = Readonly<{
  inputEnabled?: boolean;
  pluginSurfaceHost?: WorkbenchPluginSurfaceContextValue;
  registerPluginSurfaceController?: (controller: WorkbenchPluginSurfaceController | null) => void;
  onDockItemClick?: (item: WorkbenchDockItemActivation) => boolean | void;
  dockActions?: readonly WorkbenchDockAction[];
  dockCustomization?: WorkbenchDockCustomization;
  dockItems?: readonly WorkbenchHostDockItem[];
  registerExternalDockDragController?: (controller: WorkbenchExternalDockDragController | null) => void;
}>;

export function EnvWorkbenchPage(props: EnvWorkbenchPageProps = {}) {
  const notify = useNotification();
  const env = useEnvContext();
  const protocol = useProtocol();
  const terminalCatalog = useTerminalSessionCatalog();
  const i18n = useI18n();
  const fileFallbackName = () => i18n.t('filePreview.fileFallback');
  const filesFallbackTitle = () => i18n.t('workbench.widgets.files.defaultTitle');
  const previewFallbackTitle = () => i18n.t('workbench.widgets.preview.defaultTitle');
  const localizedWorkbenchWidgetDefinitions = createMemo(() => localizedRedevenWorkbenchWidgets(i18n.t));
  const storageBinding = createMemo(() => resolveEnvAppStorageBinding({
    envID: env.env_id(),
    desktopStateStorageAvailable: isDesktopStateStorageAvailable(),
  }));
  const localPreferencesKey = createMemo(() => storageBinding().workbenchLocalPreferencesKey);
  const instanceStateKey = createMemo(() => storageBinding().workbenchInstanceStateKey);
  const initialLocalState = readWorkbenchLocalPreferences(localPreferencesKey());
  const initialWorkbenchState = createWorkbenchStateFromLocalState(initialLocalState, redevenWorkbenchWidgets);
  const [workbenchState, setWorkbenchState] = createSignal<WorkbenchState>(initialWorkbenchState);
  const [localState, setLocalState] = createSignal<PersistedWorkbenchLocalState>(initialLocalState);
  const [instanceState, setInstanceState] = createSignal<RedevenWorkbenchInstanceState>(
    readPersistedWorkbenchInstanceState(instanceStateKey(), initialWorkbenchState),
  );
  const [runtimeSnapshot, setRuntimeSnapshot] = createSignal<RuntimeWorkbenchLayoutSnapshot>(
    createEmptyRuntimeWorkbenchLayoutSnapshot(),
  );
  let runtimeLayoutGeneration = 0;
  const creatingTerminals = new Map<string, number>();
  const deferredTerminalRemovals = new Set<string>();
  const [removalTarget, setRemovalTarget] = createSignal<{ id: string; title: string; revision: number; count: number } | null>(null);
  const [runtimeLayoutReady, setRuntimeLayoutReady] = createSignal(false);
  const [layoutError, setLayoutError] = createSignal<'load' | 'save' | 'conflict' | null>(null);
  const [layoutLoadAttempt, setLayoutLoadAttempt] = createSignal(0);
  const [pluginPlacementState, setPluginPlacementState] = createSignal<{
    target: PluginSurfaceLaunchTarget; placement?: WorkbenchCanvasWidgetPlacement; pending: boolean;
  } | null>(null);
  const [submitQueued, setSubmitQueued] = createSignal(false);
  const [submitInFlight, setSubmitInFlight] = createSignal(false);
  const [activeLayoutInteractions, setActiveLayoutInteractions] = createSignal(0);
  const [layoutInteractionVisualActive, setLayoutInteractionVisualActive] = createSignal(false);
  const [renderTransactionReason, setRenderTransactionReason] = createSignal<WorkbenchRenderTransactionReason | null>(null);
  const [pendingRemoteSnapshot, setPendingRemoteSnapshot] = createSignal<RuntimeWorkbenchLayoutSnapshot | null>(null);
  const [fileBrowserCommittedPaths, setFileBrowserCommittedPaths] = createSignal<Record<string, string>>({});
  const [appliedRemoteFileStateRevisions, setAppliedRemoteFileStateRevisions] = createSignal<Record<string, number>>({});
  const [pendingSyncedPreviewItems, setPendingSyncedPreviewItems] = createSignal<Record<string, RuntimeWorkbenchPreviewItem>>({});
  const [surfaceApi, setSurfaceApi] = createSignal<RedevenWorkbenchSurfaceApi | null>(null);
  const [terminalOpenRequests, setTerminalOpenRequests] = createSignal<Record<string, WorkbenchOpenTerminalRequest>>({});
  const [pendingTerminalOpenRequests, setPendingTerminalOpenRequests] = createSignal<Record<string, WorkbenchOpenTerminalRequest>>({});
  const [confirmedRuntimeTerminalWidgetIds, setConfirmedRuntimeTerminalWidgetIds] = createSignal<ReadonlySet<string>>(new Set());
  const [closingTerminalWidgetIds, setClosingTerminalWidgetIds] = createSignal<ReadonlySet<string>>(new Set());
  const [fileBrowserOpenRequests, setFileBrowserOpenRequests] = createSignal<Record<string, WorkbenchOpenFileBrowserRequest>>({});
  const [previewOpenRequests, setPreviewOpenRequests] = createSignal<Record<string, WorkbenchOpenFilePreviewRequest>>({});
  const [focusHistory, setFocusHistory] = createSignal<string[]>([]);
  const [widgetRemoveGuards, setWidgetRemoveGuards] = createSignal<Record<string, () => boolean>>({});
  const pluginSurfaceCloseByWidgetID = new Map<string, () => Promise<boolean>>();
  const closingPluginWidgetIDs = new Set<string>();
  const [localOwnerHandoffActive, setLocalOwnerHandoffActive] = createSignal(false);
  const [surfaceHost, setSurfaceHost] = createSignal<HTMLDivElement>();
  const [workbenchHudMount, setWorkbenchHudMount] = createSignal<HTMLDivElement | null>(null);
  let localOwnerHandoffToken = 0;
  let canvasScaleAnimationFrame: number | undefined;
  let canvasScaleAnimationToken = 0;
  let layoutInteractionVisualSettleTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
  let renderTransactionToken = 0;
  const renderTransactionFrames = new Set<number>();
  const pendingWidgetRemovalTimers = new Map<string, {
    releaseInteraction: () => void;
    timer: ReturnType<typeof globalThis.setTimeout>;
  }>();
  const terminalVisualCoordinator = createWorkbenchTerminalVisualCoordinator();
  const surfaceLayoutInteractionReleases: Array<() => void> = [];
  let surfaceViewportInteractionRelease: (() => void) | null = null;

  const captureTerminalMutationFence = (): WorkbenchTerminalMutationFence => ({
    envId: String(env.env_id() ?? '').trim(),
    connectionEpoch: terminalCatalog?.connectionEpoch() ?? 0,
    protocolClient: protocol.session?.(),
  });

  const terminalMutationFenceIsCurrent = (fence: WorkbenchTerminalMutationFence): boolean => (
    protocol.status() === 'connected'
    && Boolean(protocol.session?.())
    && protocol.session?.() === fence.protocolClient
    && String(env.env_id() ?? '').trim() === fence.envId
    && (terminalCatalog?.connectionEpoch() ?? 0) === fence.connectionEpoch
    && env.env.state === 'ready'
    && canLaunchProcess(env.env()?.permissions)
  );

  const runtimeWidgetStateById = createMemo(() => runtimeWorkbenchWidgetStateById(runtimeSnapshot().widget_states));
  const runtimeFilesWidgetStateById = createMemo<Record<string, RuntimeWorkbenchWidgetState>>(() => Object.fromEntries(
    runtimeSnapshot().widget_states
      .filter((state) => state.widget_type === 'redeven.files' && state.state.kind === 'files')
      .map((state) => [state.widget_id, state]),
  ));
  const runtimePreviewItemsByWidgetId = createMemo<Record<string, FileItem>>(() => Object.fromEntries(
    runtimeSnapshot().widget_states
      .filter((state) => state.widget_type === 'redeven.preview' && state.state.kind === 'preview' && state.state.item)
      .map((state) => [state.widget_id, runtimePreviewItemToFileItem(
        (state.state as Extract<RuntimeWorkbenchWidgetStateData, { kind: 'preview' }>).item as RuntimeWorkbenchPreviewItem,
        fileFallbackName(),
      )]),
  ));
  const selectedWidget = createMemo(() => {
    const selectedWidgetId = compact(workbenchState().selectedWidgetId);
    if (!selectedWidgetId) {
      return null;
    }
    return workbenchState().widgets.find((widget) => widget.id === selectedWidgetId) ?? null;
  });

  createEffect(() => {
    terminalVisualCoordinator.setSelectedWidgetId(workbenchState().selectedWidgetId);
  });

  createEffect(() => {
    const unsubscribe = subscribeWorkbenchRenderTransactions((transaction) => {
      beginRenderTransaction(transaction.reason, transaction.frameCount);
    });
    onCleanup(unsubscribe);
  });

  const runtimeWidgetExists = (widgetId: string, widgetType?: string): boolean => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId) {
      return false;
    }
    return runtimeSnapshot().widgets.some((widget) => (
      widget.widget_id === normalizedWidgetId
      && (!widgetType || widget.widget_type === widgetType)
    ));
  };

  const terminalWidgetClosing = (widgetId: string): boolean => {
    const normalizedWidgetId = compact(widgetId);
    return Boolean(normalizedWidgetId && closingTerminalWidgetIds().has(normalizedWidgetId));
  };

  const confirmRuntimeTerminalWidgets = (snapshot: RuntimeWorkbenchLayoutSnapshot) => {
    const terminalWidgetIds = snapshot.widgets
      .filter((widget) => widget.widget_type === 'redeven.terminal')
      .map((widget) => compact(widget.widget_id))
      .filter(Boolean);
    if (terminalWidgetIds.length === 0) {
      return;
    }
    setConfirmedRuntimeTerminalWidgetIds((previous) => {
      let changed = false;
      const next = new Set(previous);
      for (const widgetId of terminalWidgetIds) {
        if (!next.has(widgetId)) {
          changed = true;
          next.add(widgetId);
        }
      }
      return changed ? next : previous;
    });
  };

  const runtimeTerminalWidgetReady = (widgetId: string): boolean => {
    const normalizedWidgetId = compact(widgetId);
    return Boolean(
      normalizedWidgetId
      && !terminalWidgetClosing(normalizedWidgetId)
      && (
        runtimeWidgetExists(normalizedWidgetId, 'redeven.terminal')
        || confirmedRuntimeTerminalWidgetIds().has(normalizedWidgetId)
      ),
    );
  };

  const queueTerminalOpenRequest = (request: WorkbenchOpenTerminalRequest) => {
    const normalizedWidgetId = compact(request.widgetId);
    const workingDir = normalizeAbsolutePath(request.workingDir);
    if (!normalizedWidgetId || !workingDir || terminalWidgetClosing(normalizedWidgetId)) {
      return;
    }
    const normalizedRequest: WorkbenchOpenTerminalRequest = {
      ...request,
      widgetId: normalizedWidgetId,
      workingDir,
      preferredName: compact(request.preferredName) || undefined,
    };
    if (runtimeTerminalWidgetReady(normalizedWidgetId)) {
      setTerminalOpenRequests((previous) => ({
        ...previous,
        [normalizedWidgetId]: normalizedRequest,
      }));
      return;
    }
    setPendingTerminalOpenRequests((previous) => ({
      ...previous,
      [normalizedWidgetId]: normalizedRequest,
    }));
  };

  const resolveCanvasFrameSize = (): { width: number; height: number } => {
    const host = surfaceHost();
    const frame = host?.querySelector('[data-floe-workbench-canvas-frame="true"]') as HTMLElement | null;
    const rect = frame?.getBoundingClientRect();
    const hostRect = host?.getBoundingClientRect();
    const width = rect?.width ?? hostRect?.width ?? 0;
    const height = rect?.height ?? hostRect?.height ?? 0;
    return {
      width: Number.isFinite(width) ? width : 0,
      height: Number.isFinite(height) ? height : 0,
    };
  };

  const resolveWorkbenchAnchorWorldPoint = (
    anchor?: EnvWorkbenchHandoffAnchor,
  ): { worldX: number; worldY: number } | null => {
    const clientX = Number(anchor?.clientX);
    const clientY = Number(anchor?.clientY);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return null;
    }

    const host = surfaceHost();
    const frame = host?.querySelector('[data-floe-workbench-canvas-frame="true"]') as HTMLElement | null;
    const rect = frame?.getBoundingClientRect();
    const scale = Number(workbenchState().viewport.scale);
    if (!rect || !Number.isFinite(scale) || Math.abs(scale) <= WORKBENCH_MIN_SCALE_EPSILON) {
      return null;
    }

    return {
      worldX: (clientX - rect.left - Number(workbenchState().viewport.x)) / scale,
      worldY: (clientY - rect.top - Number(workbenchState().viewport.y)) / scale,
    };
  };

  const applyRuntimeSnapshot = (snapshot: RuntimeWorkbenchLayoutSnapshot) => {
    confirmRuntimeTerminalWidgets(snapshot);
    const current = runtimeSnapshot();
    if (
      snapshot.seq < current.seq
      || (
        snapshot.seq === current.seq
        && snapshot.revision === current.revision
        && runtimeWorkbenchSharedLayoutEqual(snapshot, current)
        && runtimeWorkbenchWidgetStatesEqual(snapshot.widget_states, current.widget_states)
      )
    ) {
      return;
    }
    setRuntimeSnapshot(snapshot);
    setWorkbenchState((previous) => {
      const next = projectWorkbenchStateFromRuntimeLayout({
        snapshot,
        localState: localState(),
        existingState: previous,
        widgetDefinitions: redevenWorkbenchWidgets,
      });
      const previousSelectedWidgetId = compact(previous.selectedWidgetId);
      if (previousSelectedWidgetId && !compact(next.selectedWidgetId)) {
        const fallbackWidgetId = resolveWorkbenchFocusFallback(
          focusHistory(),
          next.widgets,
          [previousSelectedWidgetId],
        );
        if (fallbackWidgetId) {
          return {
            ...next,
            selectedWidgetId: fallbackWidgetId,
          };
        }
      }
      return next;
    });
  };

  const applySnapshotPreservingEdits = (snapshot: RuntimeWorkbenchLayoutSnapshot, base = runtimeSnapshot()) => {
    if (snapshot.seq < runtimeSnapshot().seq) return;
    const local = extractRuntimeWorkbenchLayoutFromSurfaceState(workbenchState());
    const merged = mergeWorkbenchLayoutChanges(base, local, snapshot);
    batch(() => {
      applyRuntimeSnapshot(snapshot);
      setWorkbenchState((previous) => projectWorkbenchStateFromRuntimeLayout({
        snapshot: { ...snapshot, ...merged }, localState: localState(), existingState: previous, widgetDefinitions: redevenWorkbenchWidgets,
      }));
    });
  };

  const beginLocalOwnerHandoff = () => {
    const token = ++localOwnerHandoffToken;
    setLocalOwnerHandoffActive(true);
    requestPostInteractionFrame(() => {
      if (localOwnerHandoffToken !== token) {
        return;
      }
      setLocalOwnerHandoffActive(false);
    });
  };

  const cancelRenderTransactionFrames = () => {
    for (const frame of renderTransactionFrames) {
      cancelWorkbenchRenderFrame(frame);
    }
    renderTransactionFrames.clear();
  };

  const scheduleRenderTransactionRelease = (token: number, remainingFrames: number) => {
    const frame = requestWorkbenchRenderFrame(() => {
      renderTransactionFrames.delete(frame);
      if (renderTransactionToken !== token) {
        return;
      }
      if (remainingFrames <= 1) {
        setRenderTransactionReason(null);
        return;
      }
      scheduleRenderTransactionRelease(token, remainingFrames - 1);
    });
    renderTransactionFrames.add(frame);
  };

  const beginRenderTransaction = (
    reason: WorkbenchRenderTransactionReason,
    frameCount = WORKBENCH_RENDER_TRANSACTION_FRAME_COUNT,
  ) => {
    const nextFrameCount = Math.min(4, Math.max(1, Math.trunc(frameCount)));
    const token = ++renderTransactionToken;
    cancelRenderTransactionFrames();
    setRenderTransactionReason(reason);
    scheduleRenderTransactionRelease(token, nextFrameCount);
  };

  const bufferRuntimeSnapshot = (snapshot: RuntimeWorkbenchLayoutSnapshot) => {
    setPendingRemoteSnapshot((previous) => (shouldReplaceBufferedSnapshot(previous, snapshot) ? snapshot : previous));
  };

  const applyRemoteRuntimeSnapshotWhenReady = (snapshot: RuntimeWorkbenchLayoutSnapshot) => {
    confirmRuntimeTerminalWidgets(snapshot);
    if (submitQueued() || submitInFlight() || localOwnerHandoffActive()) {
      bufferRuntimeSnapshot(snapshot);
      return;
    }
    applySnapshotPreservingEdits(snapshot);
  };

  const applyLocalRuntimeSnapshotWhenReady = (snapshot: RuntimeWorkbenchLayoutSnapshot) => {
    confirmRuntimeTerminalWidgets(snapshot);
    if (localOwnerHandoffActive()) {
      bufferRuntimeSnapshot(snapshot);
      return;
    }
    applyRuntimeSnapshot(snapshot);
  };

  const setSurfaceWorkbenchState = (updater: (previous: WorkbenchState) => WorkbenchState) => {
    if (canvasScaleAnimationFrame !== undefined) {
      canvasScaleAnimationToken += 1;
      window.cancelAnimationFrame(canvasScaleAnimationFrame);
      canvasScaleAnimationFrame = undefined;
    }
    let shouldStartOwnerHandoff = false;
    let shouldPulseLayoutVisual = false;
    setWorkbenchState((previous) => {
      const next = updater(previous);
      if ((previous.mode ?? 'work') !== (next.mode ?? 'work')) {
        beginRenderTransaction('mode');
      }
      shouldStartOwnerHandoff = shouldTrackSurfaceOwnerHandoff(previous, next);
      shouldPulseLayoutVisual = shouldPulseLayoutVisual || workbenchViewportChanged(previous.viewport, next.viewport);
      return next;
    });
    if (shouldPulseLayoutVisual) {
      pulseLayoutInteractionVisual();
    }
    if (shouldStartOwnerHandoff) {
      const release = terminalVisualCoordinator.beginInteraction('widget_layer_switch');
      beginLocalOwnerHandoff();
      requestPostInteractionFrame(() => release.end());
    }
  };

  const cancelCanvasScaleAnimation = () => {
    canvasScaleAnimationToken += 1;
    if (canvasScaleAnimationFrame !== undefined) {
      window.cancelAnimationFrame(canvasScaleAnimationFrame);
      canvasScaleAnimationFrame = undefined;
    }
  };

  const cancelLayoutInteractionVisualSettle = () => {
    if (layoutInteractionVisualSettleTimer === undefined) {
      return;
    }
    globalThis.clearTimeout(layoutInteractionVisualSettleTimer);
    layoutInteractionVisualSettleTimer = undefined;
  };

  const scheduleLayoutInteractionVisualSettle = () => {
    cancelLayoutInteractionVisualSettle();
    layoutInteractionVisualSettleTimer = globalThis.setTimeout(() => {
      layoutInteractionVisualSettleTimer = undefined;
      if (activeLayoutInteractions() === 0) {
        setLayoutInteractionVisualActive(false);
      }
    }, WORKBENCH_LAYOUT_VISUAL_SETTLE_MS);
  };

  const pulseLayoutInteractionVisual = () => {
    cancelLayoutInteractionVisualSettle();
    setLayoutInteractionVisualActive(true);
    if (activeLayoutInteractions() === 0) {
      scheduleLayoutInteractionVisualSettle();
    }
  };

  const beginLayoutInteractionHandle = (kind: WorkbenchTerminalInteractionKind = 'widget_drag') => {
    cancelLayoutInteractionVisualSettle();
    setLayoutInteractionVisualActive(true);
    setActiveLayoutInteractions((count) => count + 1);
    const terminalVisualToken = terminalVisualCoordinator.beginInteraction(kind);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      terminalVisualToken.end();
      let reachedIdle = false;
      setActiveLayoutInteractions((count) => {
        const next = Math.max(0, count - 1);
        reachedIdle = next === 0;
        return next;
      });

      if (!reachedIdle) {
        return;
      }

      scheduleLayoutInteractionVisualSettle();
    };
  };

  const runTerminalVisualInteractionPulse = (
    kind: WorkbenchTerminalInteractionKind,
    settleMs: number,
    action?: () => void,
  ) => {
    const releaseInteraction = beginLayoutInteractionHandle(kind);
    try {
      action?.();
    } finally {
      globalThis.setTimeout(releaseInteraction, Math.max(0, settleMs));
    }
  };

  const beginSurfaceLayoutInteraction = (kind: WorkbenchTerminalInteractionKind = 'widget_drag') => {
    surfaceLayoutInteractionReleases.push(beginLayoutInteractionHandle(kind));
  };

  const endSurfaceLayoutInteraction = () => {
    surfaceLayoutInteractionReleases.pop()?.();
  };

  const beginSurfaceViewportInteraction = (kind: WorkbenchTerminalInteractionKind) => {
    surfaceViewportInteractionRelease?.();
    surfaceViewportInteractionRelease = beginLayoutInteractionHandle(kind);
  };

  const endSurfaceViewportInteraction = () => {
    surfaceViewportInteractionRelease?.();
    surfaceViewportInteractionRelease = null;
  };

  const animateCanvasScaleTo = (targetScale: number) => {
    const startViewport = workbenchState().viewport;
    const startScale = startViewport.scale;
    if (Math.abs(startScale - targetScale) <= WORKBENCH_MIN_SCALE_EPSILON) {
      cancelCanvasScaleAnimation();
      return;
    }
    const frameSize = resolveCanvasFrameSize();
    const viewportAtScale = (scale: number) => viewportForCenteredScale(startViewport, scale, frameSize);

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      cancelCanvasScaleAnimation();
      setWorkbenchState((previous) => ({
        ...previous,
        viewport: viewportAtScale(targetScale),
      }));
      return;
    }

    cancelCanvasScaleAnimation();
    const animationToken = ++canvasScaleAnimationToken;
    const startTime = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

    const step = (frameTime: number) => {
      if (canvasScaleAnimationToken !== animationToken) {
        return;
      }
      const elapsed = Math.max(0, frameTime - startTime);
      const progress = Math.min(1, elapsed / WORKBENCH_SCALE_ANIMATION_DURATION_MS);
      const easedProgress = easeOutCubic(progress);
      const nextScale = startScale + ((targetScale - startScale) * easedProgress);

      setWorkbenchState((previous) => ({
        ...previous,
        viewport: viewportAtScale(progress >= 1 ? targetScale : nextScale),
      }));

      if (progress >= 1) {
        canvasScaleAnimationFrame = undefined;
        return;
      }

      canvasScaleAnimationFrame = window.requestAnimationFrame(step);
    };

    canvasScaleAnimationFrame = window.requestAnimationFrame(step);
  };

  const minimizeCanvasScale = () => {
    if (scaleAtMinimum(workbenchState().viewport.scale)) {
      return;
    }
    const runTransition = surfaceApi()?.runViewportTransition;
    const animate = () => animateCanvasScaleTo(REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE);
    if (!runTransition) {
      runTerminalVisualInteractionPulse(
        'widget_minimize',
        WORKBENCH_SCALE_ANIMATION_DURATION_MS + WORKBENCH_LAYOUT_VISUAL_SETTLE_MS,
        animate,
      );
      return;
    }
    runTransition(animate, {
      reason: 'hud_control',
      settleMs: WORKBENCH_SCALE_ANIMATION_DURATION_MS + WORKBENCH_LAYOUT_VISUAL_SETTLE_MS,
      interactionKind: 'widget_minimize',
    });
  };

  const fitSelectedWidgetToViewport = () => {
    const widget = selectedWidget();
    const api = surfaceApi();
    if (!widget || !api) {
      return;
    }
    api.fitWidget(widget);
  };

  const tidyWorkbenchWidgetsByType = () => {
    const frameSize = resolveCanvasFrameSize();
    setSurfaceWorkbenchState((previous) => {
      if (previous.locked || previous.widgets.length <= 0) {
        return previous;
      }
      const viewportCenter = resolveViewportWorldCenter(previous.viewport, frameSize);
      const arrangedWidgets = arrangeWorkbenchWidgetsByType({
        widgets: previous.widgets,
        typeOrder: redevenWorkbenchFilterBarWidgetTypes,
        centerX: viewportCenter?.x ?? NaN,
        centerY: viewportCenter?.y ?? NaN,
      });
      if (sameWidgetPlacement(previous.widgets, arrangedWidgets)) {
        return previous;
      }
      return {
        ...previous,
        widgets: arrangedWidgets,
      };
    });
  };

  const handleWorkbenchDockItemClick = (item: WorkbenchDockItemActivation): boolean | void => {
    if (props.onDockItemClick?.(item)) {
      return true;
    }
    if (item.kind !== 'widget' || workbenchState().widgets.some((widget) => widget.type === item.id)) {
      return undefined;
    }

    const api = surfaceApi();
    const definition = localizedWorkbenchWidgetDefinitions().find((entry) => entry.type === item.id);
    const frameSize = resolveCanvasFrameSize();
    const center = resolveViewportWorldCenter(workbenchState().viewport, frameSize);
    const width = Number(definition?.defaultSize?.width);
    const height = Number(definition?.defaultSize?.height);
    if (!api || !center || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
      return undefined;
    }

    const origin = resolveFreeWorkbenchWidgetOrigin(workbenchState().widgets, width, height, center);
    const widget = api.createWidget(item.id, {
      // WorkbenchSurface.createWidget interprets worldX/worldY as the widget
      // center. The placement helper returns a collision-free top-left origin.
      worldX: origin.x + width / 2,
      worldY: origin.y + height / 2,
      centerViewport: false,
    });
    if (!widget) {
      return undefined;
    }
    api.focusWidget(widget, { centerViewport: true });
    return true;
  };

  const resolveWorkbenchContextMenuItems: RedevenWorkbenchContextMenuItemsResolver = (context) => {
    const widgetLabelByType = new Map<WorkbenchWidgetType, string>(
      localizedWorkbenchWidgetDefinitions().map((definition) => [definition.type, definition.label]),
    );
    const localizeWorkbenchMenuItem = (item: WorkbenchContextMenuItem): WorkbenchContextMenuItem => {
      if (item.kind !== 'action') {
        return item;
      }
      const addType = workbenchWidgetTypeFromMenuID(item.id, 'add');
      if (addType) {
        return {
          ...item,
          label: i18n.t('workbench.contextMenu.addWidget', {
            label: widgetLabelByType.get(addType) ?? fallbackWorkbenchContextMenuSubject(item.label, 'Add '),
          }),
        };
      }
      const goToType = workbenchWidgetTypeFromMenuID(item.id, 'goto');
      if (goToType) {
        return {
          ...item,
          label: i18n.t('workbench.contextMenu.goToWidget', {
            label: widgetLabelByType.get(goToType) ?? fallbackWorkbenchContextMenuSubject(item.label, 'Go to '),
          }),
        };
      }
      return item;
    };
    const localizedContextItems = context.items.flatMap((item) => (
      ['redeven.plugin', 'redeven.git-diff'].includes(workbenchWidgetTypeFromMenuID(item.id, 'add') ?? '')
        ? []
        : [localizeWorkbenchMenuItem(item)]
    ));
    const disabled = workbenchState().locked || context.widgets.length <= 0;
    const tidyItem: WorkbenchContextMenuItem = {
      id: 'redeven-tidy-by-type',
      kind: 'action',
      label: i18n.t('workbench.contextMenu.tidyByType'),
      icon: LayoutDashboard,
      disabled,
      onSelect: () => {
        if (disabled) {
          return;
        }
        tidyWorkbenchWidgetsByType();
        context.closeMenu();
      },
    };
    const separator: WorkbenchContextMenuItem = {
      id: 'redeven-tidy-separator',
      kind: 'separator',
    };

    const menuTarget = context.menu.target;
    const targetKind = menuTarget?.kind;
    const targetAllowsWorkbenchTidy = !targetKind
      || targetKind === 'widget'
      || (targetKind === 'canvas' && menuTarget.mode === 'work');
    if (!targetAllowsWorkbenchTidy) {
      return localizedContextItems;
    }

    if (targetKind !== 'widget' && !context.menu.widgetId) {
      return [tidyItem, separator, ...localizedContextItems];
    }

    const deleteSeparatorIndex = localizedContextItems.findIndex((item) => item.id === 'separator-delete');
    if (deleteSeparatorIndex < 0) {
      return [...localizedContextItems, separator, tidyItem];
    }
    return [
      ...localizedContextItems.slice(0, deleteSeparatorIndex),
      tidyItem,
      separator,
      ...localizedContextItems.slice(deleteSeparatorIndex),
    ];
  };

  const applyRuntimeWidgetState = (state: RuntimeWorkbenchWidgetState, eventSeq?: number) => {
    setRuntimeSnapshot((previous) => {
      const current = previous.widget_states.find((entry) => entry.widget_id === state.widget_id);
      if (
        current
        && current.revision > state.revision
      ) {
        return previous;
      }
      if (
        current
        && current.revision === state.revision
        && current.widget_type === state.widget_type
        && runtimeWorkbenchWidgetStateDataEqual(current.state, state.state)
      ) {
        return previous;
      }
      const nextStates = [
        ...previous.widget_states.filter((entry) => entry.widget_id !== state.widget_id),
        state,
      ].sort((left, right) => left.widget_id.localeCompare(right.widget_id));
      return {
        ...previous,
        seq: Math.max(previous.seq, Math.max(0, Math.trunc(Number(eventSeq ?? 0)))),
        updated_at_unix_ms: Math.max(previous.updated_at_unix_ms, state.updated_at_unix_ms),
        widget_states: nextStates,
      };
    });
  };

  const putSharedWidgetState = async (
    widgetId: string,
    widgetType: string,
    desiredState: RuntimeWorkbenchWidgetStateData,
    retry = true,
    force = false,
  ): Promise<RuntimeWorkbenchWidgetState | null> => {
    const normalizedWidgetId = compact(widgetId);
    const normalizedWidgetType = compact(widgetType);
    if (!normalizedWidgetId || !normalizedWidgetType) {
      return null;
    }
    const current = runtimeWidgetStateById()[normalizedWidgetId];
    if (!force && current && runtimeWorkbenchWidgetStateDataEqual(current.state, desiredState)) {
      return current;
    }
    try {
      const next = await putWorkbenchWidgetState(normalizedWidgetId, {
        base_revision: current?.revision ?? 0,
        widget_type: normalizedWidgetType,
        state: desiredState,
      });
      applyRuntimeWidgetState(next);
      return next;
    } catch (error) {
      if (retry && error instanceof WorkbenchWidgetStateConflictError) {
        const latestSnapshot = await getWorkbenchLayoutSnapshot();
        applyLocalRuntimeSnapshotWhenReady(latestSnapshot);
        const latest = latestSnapshot.widget_states.find((state) => state.widget_id === normalizedWidgetId);
        if (latest && runtimeWorkbenchWidgetStateDataEqual(latest.state, desiredState)) {
          return latest;
        }
        return putSharedWidgetState(normalizedWidgetId, normalizedWidgetType, desiredState, false, force);
      }
      console.warn('Failed to persist workbench widget state:', error);
      return null;
    }
  };

  createEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (
        props.inputEnabled === false
        || !runtimeLayoutReady()
        || event.defaultPrevented
        || event.isComposing
        || event.key !== 'Escape'
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
        || eventTargetUsesTextEntry(event.target)
        || selectedWidget()
        || scaleAtMinimum(workbenchState().viewport.scale)
      ) {
        return;
      }
      event.preventDefault();
      minimizeCanvasScale();
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    onCleanup(() => {
      window.removeEventListener('keydown', handleWindowKeyDown);
    });
  });

  createEffect(() => {
    layoutLoadAttempt();
    runtimeLayoutGeneration += 1;
    creatingTerminals.clear();
    deferredTerminalRemovals.clear();
    setRemovalTarget(null);
    setLayoutError(null);
    setPluginPlacementState(null);
    const localKey = localPreferencesKey();
    const instanceKey = instanceStateKey();
    const nextLocalState = readWorkbenchLocalPreferences(localKey);
    const nextWorkbenchState = createWorkbenchStateFromLocalState(nextLocalState, redevenWorkbenchWidgets);
    setWorkbenchState(nextWorkbenchState);
    setLocalState(nextLocalState);
    setRuntimeSnapshot(createEmptyRuntimeWorkbenchLayoutSnapshot());
    setRuntimeLayoutReady(false);
    setSubmitQueued(false);
    setSubmitInFlight(false);
    setActiveLayoutInteractions(0);
    setPendingRemoteSnapshot(null);
    setAppliedRemoteFileStateRevisions({});
    setFileBrowserCommittedPaths({});
    setPendingSyncedPreviewItems({});
    setInstanceState(readPersistedWorkbenchInstanceState(instanceKey, nextWorkbenchState));
    setTerminalOpenRequests({});
    setPendingTerminalOpenRequests({});
    setConfirmedRuntimeTerminalWidgetIds(new Set<string>());
    setClosingTerminalWidgetIds(new Set<string>());
    setFileBrowserOpenRequests({});
    setPreviewOpenRequests({});
    setFocusHistory([]);
    setWidgetRemoveGuards({});
    setLocalOwnerHandoffActive(false);
    localOwnerHandoffToken += 1;

    const abortController = new AbortController();

    const waitForLayoutRetry = (delayMs: number): Promise<void> => new Promise((resolve, reject) => {
      let timer: ReturnType<typeof globalThis.setTimeout>;
      const abort = () => {
        globalThis.clearTimeout(timer);
        abortController.signal.removeEventListener('abort', abort);
        reject(new DOMException('Workbench layout load aborted', 'AbortError'));
      };
      const finish = () => {
        abortController.signal.removeEventListener('abort', abort);
        resolve();
      };
      abortController.signal.addEventListener('abort', abort, { once: true });
      if (abortController.signal.aborted) {
        abort();
        return;
      }
      timer = globalThis.setTimeout(finish, delayMs);
    });

    const loadRuntimeLayout = async () => {
      try {
        let snapshot: RuntimeWorkbenchLayoutSnapshot | undefined;
        let lastError: unknown;
        const retryDelaysMs = [150, 400];
        for (let attempt = 0; ; attempt += 1) {
          try {
            snapshot = await getWorkbenchLayoutSnapshot();
            break;
          } catch (error) {
            lastError = error;
            if (abortController.signal.aborted || attempt >= retryDelaysMs.length) throw error;
            await waitForLayoutRetry(retryDelaysMs[attempt]!);
          }
        }
        if (!snapshot) throw lastError ?? new Error('Workbench layout snapshot was not returned');
        if (abortController.signal.aborted) {
          return;
        }

        if (runtimeWorkbenchLayoutIsPristine(snapshot)) {
          const initialLayout = createRedevenWorkbenchInitialLayout({
            widgetDefinitions: redevenWorkbenchWidgets,
            initialWidgetTypes: redevenWorkbenchInitialCanvasWidgetTypes,
            typeOrder: redevenWorkbenchFilterBarWidgetTypes,
            createdAtUnixMs: Date.now(),
          });
          if (initialLayout.widgets.length > 0) {
            try {
              snapshot = await putWorkbenchLayout({
                base_revision: snapshot.revision,
                widgets: initialLayout.widgets,
                sticky_notes: initialLayout.sticky_notes,
                annotations: initialLayout.annotations,
                background_layers: initialLayout.background_layers,
              });
            } catch (error) {
              if (error instanceof WorkbenchLayoutConflictError) {
                snapshot = await getWorkbenchLayoutSnapshot();
              } else {
                throw error;
              }
            }
          }
        }

        if (abortController.signal.aborted) {
          return;
        }

        applyRuntimeSnapshot(snapshot);
        setInstanceState(readPersistedWorkbenchInstanceState(instanceKey, workbenchState()));
        setRuntimeLayoutReady(true);
      } catch (error) {
        if (abortController.signal.aborted) {
          return;
        }
        console.warn('Failed to load runtime workbench layout:', error);
        setLayoutError('load');
      }
    };

    void loadRuntimeLayout();

    onCleanup(() => {
      runtimeLayoutGeneration += 1;
      abortController.abort();
    });
  });

  // The layout snapshot can load before Flowersec is connected. Its event
  // observer belongs to the current session, and must stop during reconnects.
  createEffect(() => {
    if (!runtimeLayoutReady() || protocol.status() !== 'connected' || !protocol.session?.()) return;
    const abortController = new AbortController();
    onCleanup(() => abortController.abort());

    const startRuntimeLayoutStream = async (signal: AbortSignal) => {
      let connectedOnce = false;

      while (!signal.aborted) {
        try {
          await connectWorkbenchLayoutEventStream({
            afterSeq: runtimeSnapshot().seq,
            signal,
            onEvent: (event) => {
              if (signal.aborted) return;
              if (event.type === 'layout.replaced') {
                const nextSnapshot = event.payload as RuntimeWorkbenchLayoutSnapshot;
                applyRemoteRuntimeSnapshotWhenReady(nextSnapshot);
                return;
              }

              applyRuntimeWidgetState(event.payload as RuntimeWorkbenchWidgetState, event.seq);
            },
          });
          if (signal.aborted) return;
          connectedOnce = true;
        } catch (error) {
          if (signal.aborted || isSessionEventAuthorizationError(error)) return;
          if (connectedOnce || runtimeLayoutReady()) {
            console.warn('Workbench layout event stream disconnected:', error);
          }
          connectedOnce = true;
        }

        await waitForAbortOrTimeout(signal, WORKBENCH_LAYOUT_RECONNECT_DELAY_MS);
      }
    };

    untrack(() => { void startRuntimeLayoutStream(abortController.signal); });
  });

  createEffect(() => {
    const key = localPreferencesKey();
    onCleanup(subscribeWorkbenchLocalPreferences(key, state => {
      setWorkbenchState(previous => samePersistedWorkbenchLocalState(derivePersistedWorkbenchLocalState(previous), state)
        ? previous
        : { ...previous, locked: state.locked, theme: state.theme, mode: state.mode, activeTool: state.activeTool });
    }));
  });

  createEffect(() => {
    const state = derivePersistedWorkbenchLocalState(workbenchState());
    setLocalState((previous) => (samePersistedWorkbenchLocalState(previous, state) ? previous : state));
  });

  createEffect(() => {
    const key = localPreferencesKey();
    const state = localState();
    if (!key) {
      return;
    }

    // IMPORTANT: Publish local control changes synchronously so a simultaneous
    // Settings theme edit cannot overwrite newer lock/mode/tool preferences.
    writeWorkbenchLocalPreferences(key, state);
  });

  createEffect(() => {
    if (!runtimeLayoutReady() || layoutError() === 'save' || layoutError() === 'conflict') {
      return;
    }

    const desiredLayout = extractRuntimeWorkbenchLayoutFromSurfaceState(workbenchState());
    const currentSnapshot = runtimeSnapshot();
    if (runtimeWorkbenchSharedLayoutEqual(currentSnapshot, desiredLayout)) {
      setSubmitQueued(false);
      return;
    }

    if (activeLayoutInteractions() > 0 || submitInFlight()) {
      setSubmitQueued(true);
      return;
    }

    setSubmitQueued(true);
    const addedObjects = runtimeSharedObjectCount(desiredLayout) > runtimeSharedObjectCount(currentSnapshot);
    const delayMs = addedObjects ? WORKBENCH_LAYOUT_FAST_FLUSH_DELAY_MS : WORKBENCH_LAYOUT_FLUSH_DELAY_MS;
    const timer = globalThis.setTimeout(async () => {
      const nextDesiredLayout = extractRuntimeWorkbenchLayoutFromSurfaceState(workbenchState());
      if (runtimeWorkbenchSharedLayoutEqual(runtimeSnapshot(), nextDesiredLayout)) {
        setSubmitQueued(false);
        return;
      }

      setSubmitInFlight(true);
      const submittedBase = runtimeSnapshot();
      const generation = runtimeLayoutGeneration;
      try {
        const nextSnapshot = await putWorkbenchLayout({
          base_revision: runtimeSnapshot().revision,
          widgets: nextDesiredLayout.widgets,
          sticky_notes: nextDesiredLayout.sticky_notes,
          annotations: nextDesiredLayout.annotations,
          background_layers: nextDesiredLayout.background_layers,
        });
        if (generation !== runtimeLayoutGeneration) return;
        applySnapshotPreservingEdits(nextSnapshot, { ...submittedBase, ...nextDesiredLayout });
        setLayoutError(null);
      } catch (error) {
        if (generation !== runtimeLayoutGeneration) return;
        if (error instanceof WorkbenchLayoutConflictError) {
          try {
            const latestSnapshot = await getWorkbenchLayoutSnapshot();
            if (generation !== runtimeLayoutGeneration) return;
            applySnapshotPreservingEdits(latestSnapshot, submittedBase);
            setLayoutError('conflict');
          } catch (refreshError) {
            if (generation !== runtimeLayoutGeneration) return;
            setLayoutError('save');
            console.warn('Failed to refresh workbench layout after conflict:', refreshError);
          }
        } else {
          setLayoutError('save');
          console.warn('Failed to persist workbench layout:', error);
        }
      } finally {
        if (generation === runtimeLayoutGeneration) {
          setSubmitQueued(false);
          setSubmitInFlight(false);
        }
      }
    }, delayMs);

    onCleanup(() => {
      globalThis.clearTimeout(timer);
    });
  });

  createEffect(() => {
    const bufferedSnapshot = pendingRemoteSnapshot();
    if (!bufferedSnapshot || submitQueued() || submitInFlight() || localOwnerHandoffActive()) {
      return;
    }
    setPendingRemoteSnapshot(null);
    if (layoutError() === 'save' || layoutError() === 'conflict') applySnapshotPreservingEdits(bufferedSnapshot);
    else applyRuntimeSnapshot(bufferedSnapshot);
  });

  createEffect(() => {
    if (!runtimeLayoutReady()) {
      return;
    }
    const key = instanceStateKey();
    const state = instanceState();
    if (!key) {
      return;
    }

    const timer = globalThis.setTimeout(() => {
      writeUIStorageJSON(key, state);
    }, WORKBENCH_PERSIST_DELAY_MS);

    onCleanup(() => {
      globalThis.clearTimeout(timer);
    });
  });

  createEffect(() => {
    const widgets = workbenchState().widgets;
    const widgetIds = new Set(widgets.map((widget) => widget.id));

    setInstanceState((previous) => {
      const next = reconcileWorkbenchInstanceState(previous, widgets);
      return sameInstanceState(previous, next) ? previous : next;
    });
    setTerminalOpenRequests((previous) => filterRequestRecordByWidgetIds(previous, widgetIds));
    setPendingTerminalOpenRequests((previous) => filterRequestRecordByWidgetIds(previous, widgetIds));
    setConfirmedRuntimeTerminalWidgetIds((previous) => filterStringSetByWidgetIds(previous, widgetIds));
    setFileBrowserOpenRequests((previous) => filterRequestRecordByWidgetIds(previous, widgetIds));
    setPreviewOpenRequests((previous) => filterRequestRecordByWidgetIds(previous, widgetIds));
    setWidgetRemoveGuards((previous) => filterGuardRecordByWidgetIds(previous, widgetIds));
    setFileBrowserCommittedPaths((previous) => filterStringRecordByWidgetIds(previous, widgetIds));
    setAppliedRemoteFileStateRevisions((previous) => filterNumberRecordByWidgetIds(previous, widgetIds));
    setPendingSyncedPreviewItems((previous) => filterPreviewItemRecordByWidgetIds(previous, widgetIds));
  });

  createEffect(() => {
    const pending = pendingTerminalOpenRequests();
    const readyRequests: Record<string, WorkbenchOpenTerminalRequest> = {};
    const nextPending: Record<string, WorkbenchOpenTerminalRequest> = {};
    let changed = false;

    for (const [widgetId, request] of Object.entries(pending)) {
      if (runtimeTerminalWidgetReady(widgetId)) {
        readyRequests[widgetId] = request;
        changed = true;
      } else {
        nextPending[widgetId] = request;
      }
    }

    if (!changed) {
      return;
    }

    batch(() => {
      setPendingTerminalOpenRequests(nextPending);
      setTerminalOpenRequests((previous) => ({
        ...previous,
        ...readyRequests,
      }));
    });
  });

  createEffect(() => {
    const runtimeStates = runtimeFilesWidgetStateById();
    const committedPaths = fileBrowserCommittedPaths();
    const appliedRevisions = appliedRemoteFileStateRevisions();

    const nextRequests: Record<string, WorkbenchOpenFileBrowserRequest> = {};
    const nextCommittedPaths = { ...committedPaths };
    const nextAppliedRevisions = { ...appliedRevisions };
    let shouldUpdateRequests = false;
    let shouldUpdateCommittedPaths = false;
    let shouldUpdateAppliedRevisions = false;

    for (const state of Object.values(runtimeStates)) {
      const currentPath = state.state.kind === 'files' ? state.state.current_path : '';
      if (!currentPath) {
        continue;
      }

      const widgetId = state.widget_id;
      const currentCommittedPath = normalizeAbsolutePath(committedPaths[widgetId] ?? '');
      const currentAppliedRevision = Math.max(0, Math.trunc(Number(appliedRevisions[widgetId] ?? 0)));

      if (state.revision <= currentAppliedRevision) {
        continue;
      }

      nextAppliedRevisions[widgetId] = state.revision;
      shouldUpdateAppliedRevisions = true;

      if (currentCommittedPath === currentPath) {
        continue;
      }

      nextCommittedPaths[widgetId] = currentPath;
      shouldUpdateCommittedPaths = true;
      nextRequests[widgetId] = {
        requestId: `shared-files:${widgetId}:${state.revision}`,
        widgetId,
        path: currentPath,
        rootId: state.state.kind === 'files' ? state.state.root_id : undefined,
      };
      shouldUpdateRequests = true;
    }

    if (!shouldUpdateRequests && !shouldUpdateCommittedPaths && !shouldUpdateAppliedRevisions) {
      return;
    }

    batch(() => {
      if (shouldUpdateCommittedPaths) {
        setFileBrowserCommittedPaths(nextCommittedPaths);
      }
      if (shouldUpdateAppliedRevisions) {
        setAppliedRemoteFileStateRevisions(nextAppliedRevisions);
      }
      if (shouldUpdateRequests) {
        setFileBrowserOpenRequests((previous) => ({
          ...previous,
          ...nextRequests,
        }));
      }
    });
  });

  createEffect(() => {
    const selectedWidgetId = compact(workbenchState().selectedWidgetId);
    if (!selectedWidgetId) {
      return;
    }

    const selectedWidget = workbenchState().widgets.find((widget) => widget.id === selectedWidgetId);
    if (!selectedWidget) {
      return;
    }

    setInstanceState((previous) => {
      if (previous.latestWidgetIdByType[selectedWidget.type] === selectedWidgetId) {
        return previous;
      }
      return {
        ...previous,
        latestWidgetIdByType: {
          ...previous.latestWidgetIdByType,
          [selectedWidget.type]: selectedWidgetId,
        },
      };
    });
  });

  createEffect(() => {
    const widgets = workbenchState().widgets;
    const selectedWidgetId = compact(workbenchState().selectedWidgetId);
    setFocusHistory((previous) => {
      const next = recordWorkbenchFocus(previous, widgets, selectedWidgetId);
      return sameStringArray(previous, next) ? previous : next;
    });
  });

  createEffect(() => {
    env.workbenchOverviewEntrySeq();
    const request = env.workbenchOverviewEntry();
    const requestId = compact(request?.requestId);
    const api = surfaceApi();
    if (!requestId || !request || !api || !runtimeLayoutReady()) {
      return;
    }

    api.enterOverview();
    env.consumeWorkbenchOverviewEntry(requestId);
  });

  createEffect(() => {
    const host = surfaceHost();
    if (!host) {
      setWorkbenchHudMount(null);
      return;
    }

    const syncHudMount = () => {
      const nextMount = host.querySelector('.workbench-hud');
      setWorkbenchHudMount(nextMount instanceof HTMLDivElement ? nextMount : null);
    };

    syncHudMount();
    if (typeof MutationObserver !== 'function') {
      return;
    }

    const observer = new MutationObserver(() => syncHudMount());
    observer.observe(host, { childList: true, subtree: true });
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    env.workbenchSurfaceActivationSeq();
    const request = env.workbenchSurfaceActivation();
    const requestId = String(request?.requestId ?? '').trim();
    const api = surfaceApi();
    if (!requestId || !request || !api) {
      return;
    }
    env.consumeWorkbenchSurfaceActivation(requestId);

    untrack(() => {
      const widgetType = envWidgetTypeForSurface(request.surfaceId);
      const requestedEnsureVisible = request.ensureVisible ?? true;
      const requestedCenterViewport = request.centerViewport;
      const anchorPoint = resolveWorkbenchAnchorWorldPoint(request.workbenchAnchor);
      const shouldFocusWidget = request.focus !== false;
      const stateBeforeActivation = workbenchState();
      const frameSizeBeforeActivation = resolveCanvasFrameSize();
      const centerCreatedWidget = !anchorPoint
        && requestedCenterViewport !== false
        && (requestedCenterViewport === true || requestedEnsureVisible);
      const createWidgetOptions = {
        centerViewport: shouldFocusWidget ? false : centerCreatedWidget,
        ...(anchorPoint ? anchorPoint : {}),
      };
      let widget: WorkbenchWidgetItem | null = null;
      let createdWidget = false;

      if (isRedevenWorkbenchMultiInstanceWidgetType(widgetType)) {
        const normalizedRequestedWidgetId = compact(request.widgetId);
        const openStrategy = request.openStrategy ?? 'focus_latest_or_create';
        const latestWidgetId = instanceState().latestWidgetIdByType[widgetType] ?? null;
        const preferredWidget = normalizedRequestedWidgetId
          ? api.findWidgetById(normalizedRequestedWidgetId)
          : null;

        if (preferredWidget && preferredWidget.type === widgetType) {
          widget = preferredWidget;
        } else if (openStrategy === 'create_new') {
          const release = terminalVisualCoordinator.beginInteraction('widget_create');
          try {
            widget = api.createWidget(widgetType, createWidgetOptions);
            createdWidget = Boolean(widget);
          } finally {
            requestPostInteractionFrame(() => release.end());
          }
        } else {
          const latestWidget = latestWidgetId ? api.findWidgetById(latestWidgetId) : null;
          widget = latestWidget?.type === widgetType
            ? latestWidget
            : pickLatestWorkbenchWidget(stateBeforeActivation.widgets, widgetType, normalizedRequestedWidgetId);

          if (!widget) {
            const release = terminalVisualCoordinator.beginInteraction('widget_create');
            try {
              widget = api.createWidget(widgetType, createWidgetOptions);
              createdWidget = Boolean(widget);
            } finally {
              requestPostInteractionFrame(() => release.end());
            }
          }
        }
      } else {
        const existingWidget = api.findWidgetByType(widgetType)
          ?? stateBeforeActivation.widgets.find((entry) => entry.type === widgetType)
          ?? null;
        if (existingWidget && existingWidget.type === widgetType) {
          widget = existingWidget;
        } else {
          const release = terminalVisualCoordinator.beginInteraction('widget_create');
          try {
            widget = api.createWidget(widgetType, createWidgetOptions);
            createdWidget = Boolean(widget);
          } finally {
            requestPostInteractionFrame(() => release.end());
          }
        }
      }

      if (widget && shouldFocusWidget) {
        const viewportPolicy = resolveWorkbenchActivationViewportPolicy({
          created: createdWidget,
          visibleBeforeActivation: !createdWidget && isWorkbenchWidgetProjectedVisible(
            widget,
            stateBeforeActivation.viewport,
            frameSizeBeforeActivation,
          ),
          requestedEnsureVisible,
          requestedCenterViewport,
          hasAnchorPoint: Boolean(anchorPoint),
        });
        api.focusWidget(widget, { centerViewport: viewportPolicy === 'center' });
      }

      if (widget) {
        setInstanceState((previous) => ({
          ...previous,
          latestWidgetIdByType: {
            ...previous.latestWidgetIdByType,
            [widget.type]: widget.id,
          },
        }));
      }

      if (widget?.type === 'redeven.terminal') {
        const workingDir = normalizeAbsolutePath(request.terminalPayload?.workingDir ?? '');
        if (workingDir) {
          queueTerminalOpenRequest({
            requestId,
            widgetId: widget.id,
            workingDir,
            preferredName: compact(request.terminalPayload?.preferredName) || undefined,
          });
        }
      }

      if (widget?.type === 'redeven.files') {
        const path = normalizeAbsolutePath(request.fileBrowserPayload?.path ?? '');
        if (path) {
          const homePath = normalizeAbsolutePath(request.fileBrowserPayload?.homePath ?? '');
          setFileBrowserOpenRequests((previous) => ({
            ...previous,
            [widget.id]: {
              requestId,
              widgetId: widget.id,
              path,
              homePath: homePath || undefined,
              title: compact(request.fileBrowserPayload?.title) || undefined,
            },
          }));
        }
      }
    });
  });

  let latestFileOpen = '';
  createEffect(() => {
    env.workbenchFilePreviewActivationSeq();
    const request = env.workbenchFilePreviewActivation();
    const requestId = compact(request?.requestId);
    const api = surfaceApi();
    if (!requestId || !request || !api || !runtimeLayoutReady()) {
      return;
    }
    env.consumeWorkbenchFilePreviewActivation(requestId);
    latestFileOpen = requestId;

    untrack(() => {
      const previewPath = normalizeAbsolutePath(request.item?.path ?? '');
      if (!previewPath) {
        return;
      }

      const requestedEnsureVisible = request.ensureVisible ?? true;
      const requestedCenterViewport = request.centerViewport;
      const openStrategy: RuntimeWorkbenchOpenPreviewStrategy = request.openStrategy ?? 'same_file_or_create';
      const normalizedItem: FileItem = {
        ...request.item,
        id: compact(request.item?.id) || previewPath,
        type: 'file',
        path: previewPath,
        name: compact(request.item?.name) || basenameFromAbsolutePath(previewPath) || fileFallbackName(),
      };
      const previewDefinition = redevenWorkbenchWidgets.find((definition) => definition.type === 'redeven.preview');
      const stateBeforeActivation = workbenchState();
      const frameSize = resolveCanvasFrameSize();
      const viewportCenter = resolveViewportWorldCenter(stateBeforeActivation.viewport, frameSize);
      const defaultWidth = Number(previewDefinition?.defaultSize?.width);
      const defaultHeight = Number(previewDefinition?.defaultSize?.height);

      void openWorkbenchPreview({
        request_id: requestId,
        item: fileItemToRuntimePreviewItem(normalizedItem, fileFallbackName()),
        open_strategy: openStrategy,
        viewport: {
          ...(viewportCenter ? {
            center_x: viewportCenter.x,
            center_y: viewportCenter.y,
          } : {}),
          ...(Number.isFinite(defaultWidth) && defaultWidth > 0 ? { default_width: defaultWidth } : {}),
          ...(Number.isFinite(defaultHeight) && defaultHeight > 0 ? { default_height: defaultHeight } : {}),
        },
      })
        .then((result) => {
          const release = result.created
            ? terminalVisualCoordinator.beginInteraction('widget_create')
            : null;
          try {
            batch(() => {
              applyRuntimeSnapshot(result.snapshot);
              applyRuntimeWidgetState(result.widget_state);
              setInstanceState((previous) => ({
                ...previous,
                latestWidgetIdByType: {
                  ...previous.latestWidgetIdByType,
                  'redeven.preview': result.widget_id,
                },
                previewItemsByWidgetId: {
                  ...previous.previewItemsByWidgetId,
                  [result.widget_id]: normalizedItem,
                },
              }));
              updateWidgetTitle(result.widget_id, buildWorkbenchFilePreviewTitle(normalizedItem, previewFallbackTitle()));
              setPreviewOpenRequests((previous) => ({
                ...previous,
                [result.widget_id]: {
                  requestId,
                  widgetId: result.widget_id,
                  item: normalizedItem,
                  location: latestFileOpen === requestId ? request.location : undefined,
                },
              }));
            });
          } finally {
            if (release) {
              requestPostInteractionFrame(() => release.end());
            }
          }

          const widget = api.findWidgetById(result.widget_id)
            ?? workbenchState().widgets.find((entry) => entry.id === result.widget_id && entry.type === 'redeven.preview')
            ?? null;
          if (!widget) {
            return;
          }

          if (request.focus !== false && latestFileOpen === requestId) {
            const viewportPolicy = resolveWorkbenchActivationViewportPolicy({
              created: Boolean(result.created),
              visibleBeforeActivation: !result.created && isWorkbenchWidgetProjectedVisible(
                widget,
                stateBeforeActivation.viewport,
                frameSize,
              ),
              requestedEnsureVisible,
              requestedCenterViewport,
              hasAnchorPoint: false,
            });
            api.focusWidget(widget, { centerViewport: viewportPolicy === 'center' });
          }
        })
        .catch((error) => {
          console.warn('Failed to open workbench preview:', error);
        });
    });
  });

  createEffect(() => {
    const request = env.workbenchGitDiffActivation();
    const api = surfaceApi();
    if (!request || !api || !runtimeLayoutReady()) return;
    env.consumeWorkbenchGitDiffActivation(request.requestId);
    untrack(() => {
      const stateBefore = workbenchState();
      const frame = resolveCanvasFrameSize();
      const center = resolveViewportWorldCenter(stateBefore.viewport, frame);
      const generation = runtimeLayoutGeneration;
      const definition = redevenWorkbenchWidgets.find((entry) => entry.type === 'redeven.git-diff')!;
      void openWorkbenchGitDiff({ diff: request.target, viewport: {
        ...(center ? { center_x: center.x, center_y: center.y } : {}),
        default_width: definition.defaultSize.width, default_height: definition.defaultSize.height,
      } }).then((result) => {
        if (generation !== runtimeLayoutGeneration) return;
        const base = runtimeSnapshot();
        applySnapshotPreservingEdits(result.snapshot, {
          ...base, widgets: workbenchState().widgets.some((widget) => widget.id === result.widget_id)
            ? base.widgets : base.widgets.filter((widget) => widget.widget_id !== result.widget_id),
        });
        const widget = api.findWidgetById(result.widget_id);
        if (widget) api.focusWidget(widget, { centerViewport: resolveWorkbenchActivationViewportPolicy({
          created: result.created,
          visibleBeforeActivation: !result.created && isWorkbenchWidgetProjectedVisible(widget, stateBefore.viewport, frame),
          requestedEnsureVisible: true, requestedCenterViewport: undefined, hasAnchorPoint: false,
        }) === 'center' });
      }).catch(() => {
        if (generation === runtimeLayoutGeneration) notify.error(i18n.t('gitDiff.title'), i18n.t('gitDiff.failedPatch'));
      });
    });
  });

  const updateWidgetTitle = (widgetId: string, title: string) => {
    const normalizedWidgetId = compact(widgetId);
    const normalizedTitle = compact(title);
    if (!normalizedWidgetId || !normalizedTitle) {
      return;
    }

    const api = surfaceApi();
    if (api) {
      api.updateWidgetTitle(normalizedWidgetId, normalizedTitle);
      return;
    }

    setWorkbenchState((previous) => ({
      ...previous,
      widgets: previous.widgets.map((widget) =>
        widget.id === normalizedWidgetId && widget.title !== normalizedTitle
          ? { ...widget, title: normalizedTitle }
          : widget
      ),
    }));
  };

  const removeWidget = (widgetId: string, options?: { ownVisualInteraction?: boolean }) => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId) {
      return;
    }
    const release = options?.ownVisualInteraction === false
      ? null
      : terminalVisualCoordinator.beginInteraction('widget_close');
    let shouldStartOwnerHandoff = false;
    setWorkbenchState((previous) => {
      const nextWidgets = previous.widgets.filter((widget) => widget.id !== normalizedWidgetId);
      const previousSelectedWidgetId = compact(previous.selectedWidgetId);
      const selectedWidgetId = previousSelectedWidgetId === normalizedWidgetId
        ? resolveWorkbenchFocusFallback(
          focusHistory(),
          nextWidgets,
          [normalizedWidgetId],
        )
        : previous.selectedWidgetId;
      shouldStartOwnerHandoff = Boolean(selectedWidgetId && selectedWidgetId !== previousSelectedWidgetId);
      return {
        ...previous,
        widgets: nextWidgets,
        selectedWidgetId,
      };
    });
    if (shouldStartOwnerHandoff) {
      beginLocalOwnerHandoff();
    }
    if (release) {
      requestPostInteractionFrame(() => release.end());
    }
  };

  createEffect(() => {
    for (const state of runtimeSnapshot().widget_states) {
      if (state.widget_type !== 'redeven.plugin' || state.state.kind !== 'plugin') continue;
      updateWidgetTitle(state.widget_id, state.state.display_name || state.state.plugin_id);
    }
  });

  const pluginStateMatchesTarget = (
    state: RuntimeWorkbenchWidgetState,
    target: Pick<PluginSurfaceLaunchTarget, 'pluginInstanceID' | 'surfaceID'>,
  ) => state.widget_type === 'redeven.plugin'
    && state.state.kind === 'plugin'
    && state.state.plugin_instance_id === target.pluginInstanceID
    && state.state.surface_id === target.surfaceID;

  const pluginWidgetState = (target: PluginSurfaceLaunchTarget) => ({
    kind: 'plugin' as const,
    plugin_instance_id: target.pluginInstanceID,
    plugin_id: target.pluginID,
    surface_id: target.surfaceID,
    display_name: target.displayName ?? target.pluginID,
    expected_management_revision: target.expectedManagementRevision,
  });

  const openPluginWorkbenchSurface = async (
    target: PluginSurfaceLaunchTarget,
    placement?: WorkbenchCanvasWidgetPlacement,
  ): Promise<void> => {
    const api = surfaceApi();
    if (!api || !runtimeLayoutReady()) throw new Error(i18n.t('uiCopy.plugin.surfaceFailed'));
    const definition = redevenWorkbenchWidgets.find((entry) => entry.type === 'redeven.plugin')!;
    const center = placement
      ? { x: placement.centerWorld.worldX, y: placement.centerWorld.worldY }
      : resolveViewportWorldCenter(workbenchState().viewport, resolveCanvasFrameSize());
    const request = {
      state: pluginWidgetState(target),
      viewport: {
        ...(center ? { center_x: center.x, center_y: center.y } : {}),
        default_width: definition.defaultSize.width,
        default_height: definition.defaultSize.height,
      },
    };
    const generation = runtimeLayoutGeneration;
    setPluginPlacementState({ target, placement, pending: true });
    try {
      const result = await openWorkbenchPlugin(request);
      if (generation !== runtimeLayoutGeneration) throw new Error(i18n.t('uiCopy.plugin.continuity.loading'));
      // An explicit open may follow a locally removed but not yet saved widget.
      // Reusing its authoritative placement is itself the new user intent.
      const base = runtimeSnapshot();
      applySnapshotPreservingEdits(result.snapshot, {
        ...base, widgets: workbenchState().widgets.some((widget) => widget.id === result.widget_id)
          ? base.widgets : base.widgets.filter((widget) => widget.widget_id !== result.widget_id),
      });
      const widget = api.findWidgetById(result.widget_id);
      if (widget) api.focusWidget(widget, { centerViewport: !result.created || !placement });
      setPluginPlacementState(null);
    } catch (error) {
      if (generation !== runtimeLayoutGeneration) throw error;
      // A lost response may follow a committed placement. Reconcile the exact
      // saved target before presenting a retry, without deleting any component.
      try {
        const snapshot = await getWorkbenchLayoutSnapshot();
        if (generation !== runtimeLayoutGeneration) throw error;
        applySnapshotPreservingEdits(snapshot);
        const saved = snapshot.widget_states.find((state) => pluginStateMatchesTarget(state, target)
          && state.state.kind === 'plugin' && state.state.plugin_id === target.pluginID
          && state.state.expected_management_revision >= target.expectedManagementRevision);
        if (saved) {
          const widget = api.findWidgetById(saved.widget_id);
          if (widget) api.focusWidget(widget, { centerViewport: !placement });
          setPluginPlacementState(null);
          return;
        }
      } catch { /* The original placement error remains the action outcome. */ }
      if (generation !== runtimeLayoutGeneration) throw error;
      setPluginPlacementState({ target, placement, pending: false });
      throw error;
    }
  };

  const releasePluginWorkbenchSurfaces = async (pluginInstanceID?: string): Promise<void> => {
    for (const state of runtimeSnapshot().widget_states) {
      if (state.widget_type !== 'redeven.plugin' || state.state.kind !== 'plugin'
        || (pluginInstanceID && state.state.plugin_instance_id !== pluginInstanceID)) continue;
      const close = pluginSurfaceCloseByWidgetID.get(state.widget_id);
      if (close && !(await close())) throw new Error(i18n.t('uiCopy.plugin.surfaceCleanupFailed'));
      pluginSurfaceCloseByWidgetID.delete(state.widget_id);
    }
  };

  let pluginControllerTail = Promise.resolve();
  const serializePluginControllerOperation = (operation: () => Promise<void>): Promise<void> => {
    const next = pluginControllerTail.then(operation, operation);
    pluginControllerTail = next.catch(() => undefined);
    return next;
  };
  const pluginSurfaceController: WorkbenchPluginSurfaceController = {
    open: (target, placement) => serializePluginControllerOperation(() => openPluginWorkbenchSurface(target, placement)),
    releasePlugin: (pluginInstanceID) => serializePluginControllerOperation(() => releasePluginWorkbenchSurfaces(pluginInstanceID)),
    releaseAll: () => serializePluginControllerOperation(() => releasePluginWorkbenchSurfaces()),
    focus: (target) => {
      const state = runtimeSnapshot().widget_states.find((state) => pluginStateMatchesTarget(state, target));
      const widget = state && surfaceApi()?.findWidgetById(state.widget_id);
      if (widget) surfaceApi()?.focusWidget(widget, { centerViewport: false });
    },
  };
  const reconcilingPluginWidgetIDs = new Set<string>();
  createEffect(() => {
    const resolver = props.pluginSurfaceHost?.resolveTarget;
    if (!resolver) return;
    for (const state of runtimeSnapshot().widget_states) {
      if (state.widget_type !== 'redeven.plugin' || state.state.kind !== 'plugin') continue;
      const target = resolver({
        pluginID: state.state.plugin_id, pluginInstanceID: state.state.plugin_instance_id,
        surfaceID: state.state.surface_id, displayName: state.state.display_name,
        expectedManagementRevision: state.state.expected_management_revision,
      });
      if (!target || runtimeWorkbenchWidgetStateDataEqual(pluginWidgetState(target), state.state)
        || reconcilingPluginWidgetIDs.has(state.widget_id)) continue;
      reconcilingPluginWidgetIDs.add(state.widget_id);
      // Refresh only this existing binding; a concurrent explicit removal must
      // never turn a background refresh into a new placement or focus request.
      void putSharedWidgetState(state.widget_id, 'redeven.plugin', pluginWidgetState(target))
        .then((saved) => { if (!saved) throw new Error(i18n.t('uiCopy.plugin.surfaceFailed')); })
        .catch(props.pluginSurfaceHost.onRetirementError)
        .finally(() => reconcilingPluginWidgetIDs.delete(state.widget_id));
    }
  });
  createEffect(() => {
    if (!props.registerPluginSurfaceController) return;
    props.registerPluginSurfaceController(pluginSurfaceController);
    onCleanup(() => props.registerPluginSurfaceController?.(null));
  });

  const markTerminalWidgetClosing = (widgetId: string) => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId) {
      return;
    }
    setClosingTerminalWidgetIds((previous) => {
      if (previous.has(normalizedWidgetId)) {
        return previous;
      }
      const next = new Set(previous);
      next.add(normalizedWidgetId);
      return next;
    });
  };

  const closeTerminalWindow = async (widgetId: string, revision: number) => {
    const generation = runtimeLayoutGeneration;
    markTerminalWidgetClosing(widgetId);
    try {
      const response = await closeWorkbenchTerminalWidgetSessions(widgetId, revision);
      if (generation !== runtimeLayoutGeneration) return;
      applyRuntimeWidgetState(response.widget_state);
      if (response.failed_sessions.length) {
        notify.error(i18n.t('terminal.title'), response.failed_sessions.map(failure => `${failure.session_id}: ${failure.error}`).join('\n'));
      } else removeWidget(widgetId);
    } catch (error) {
      if (generation === runtimeLayoutGeneration) notify.error(i18n.t('terminal.title'), error instanceof Error ? error.message : String(error));
    } finally {
      if (generation === runtimeLayoutGeneration) setClosingTerminalWidgetIds(previous => {
        const next = new Set(previous);
        next.delete(widgetId);
        return next;
      });
    }
  };

  const requestWidgetRemoval = (widgetId: string, confirmedRevision?: number) => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId) {
      return;
    }
    if (pendingWidgetRemovalTimers.has(normalizedWidgetId)) {
      return;
    }
    const guard = widgetRemoveGuards()[normalizedWidgetId];
    if (guard && !guard()) {
      return;
    }
    const widget = workbenchState().widgets.find((entry) => entry.id === normalizedWidgetId);
    if (widget?.type === 'redeven.plugin') {
      if (closingPluginWidgetIDs.has(normalizedWidgetId)) return;
      closingPluginWidgetIDs.add(normalizedWidgetId);
      const host = surfaceHost();
      const widgetElement = host?.querySelector(
        `[data-redeven-workbench-widget-id="${escapeWorkbenchWidgetIdSelectorValue(normalizedWidgetId)}"]`,
      );
      if (widgetElement instanceof HTMLElement) {
        widgetElement.setAttribute('data-redeven-workbench-widget-closing', 'true');
        widgetElement.style.pointerEvents = 'none';
      }
      const releaseInteraction = beginLayoutInteractionHandle('widget_close');
      void serializePluginControllerOperation(async () => {
        try {
          const close = pluginSurfaceCloseByWidgetID.get(normalizedWidgetId);
          if (close && !(await close())) return;
          pluginSurfaceCloseByWidgetID.delete(normalizedWidgetId);
          removeWidget(normalizedWidgetId, { ownVisualInteraction: false });
        } catch (error) {
          props.pluginSurfaceHost?.onRetirementError(error);
        } finally {
          closingPluginWidgetIDs.delete(normalizedWidgetId);
          if (widgetElement instanceof HTMLElement && widgetElement.isConnected) {
            widgetElement.removeAttribute('data-redeven-workbench-widget-closing');
            widgetElement.style.pointerEvents = '';
          }
          releaseInteraction();
        }
      });
      return;
    }
    if (widget?.type === 'redeven.terminal') {
      if (terminalWidgetClosing(normalizedWidgetId)) return;
      if (creatingTerminals.has(normalizedWidgetId)) {
        deferredTerminalRemovals.add(normalizedWidgetId);
        return;
      }
      const state = runtimeWidgetStateById()[normalizedWidgetId];
      const count = uniqueTerminalMembers(workbenchInstancesContextValue.terminalWidgets(), normalizedWidgetId).length;
      if (count && confirmedRevision !== state?.revision) {
        setRemovalTarget({ id: normalizedWidgetId, title: widget.title || i18n.t('terminal.title'), count, revision: state.revision });
        return;
      }
      void closeTerminalWindow(normalizedWidgetId, state?.revision ?? 0);
      return;
    }
    const host = surfaceHost();
    const widgetElement = host?.querySelector(
      `[data-redeven-workbench-widget-id="${escapeWorkbenchWidgetIdSelectorValue(normalizedWidgetId)}"]`,
    );
    if (widgetElement instanceof HTMLElement) {
      widgetElement.setAttribute('data-redeven-workbench-widget-closing', 'true');
      widgetElement.style.pointerEvents = 'none';
    }
    const releaseInteraction = beginLayoutInteractionHandle('widget_close');
    const timer = globalThis.setTimeout(() => {
      pendingWidgetRemovalTimers.delete(normalizedWidgetId);
      removeWidget(normalizedWidgetId, { ownVisualInteraction: false });
      releaseInteraction();
    }, WORKBENCH_WIDGET_CLOSE_DEFER_MS);
    pendingWidgetRemovalTimers.set(normalizedWidgetId, { releaseInteraction, timer });
  };

  const runtimeTerminalSessionIds = (widgetId: string): string[] => {
    const state = runtimeWidgetStateById()[widgetId];
    if (state?.widget_type !== 'redeven.terminal' || state.state.kind !== 'terminal') {
      return [];
    }
    return state.state.session_ids;
  };

  const runtimeTerminalGeometryPreferences = (widgetId: string): RedevenWorkbenchTerminalGeometryPreferences => {
    const state = runtimeWidgetStateById()[widgetId];
    if (state?.widget_type !== 'redeven.terminal' || state.state.kind !== 'terminal') {
      return DEFAULT_TERMINAL_GEOMETRY_PREFERENCES;
    }
    return normalizeWorkbenchTerminalGeometryPreferences({
      fontSize: state.state.font_size,
      fontFamilyId: state.state.font_family_id,
    });
  };

  const putSharedTerminalState = async (
    widgetId: string,
    buildDesiredState: (
      latest: Extract<RuntimeWorkbenchWidgetStateData, { kind: 'terminal' }>,
    ) => Extract<RuntimeWorkbenchWidgetStateData, { kind: 'terminal' }>,
    retry = true,
  ): Promise<RuntimeWorkbenchWidgetState | null> => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId || !runtimeTerminalWidgetReady(normalizedWidgetId)) {
      return null;
    }
    const current = runtimeWidgetStateById()[normalizedWidgetId];
    const currentTerminalState: Extract<RuntimeWorkbenchWidgetStateData, { kind: 'terminal' }> =
      current?.widget_type === 'redeven.terminal' && current.state.kind === 'terminal'
        ? current.state
        : { kind: 'terminal', session_ids: [] };
    const desiredState = buildDesiredState(currentTerminalState);
    if (current && runtimeWorkbenchWidgetStateDataEqual(current.state, desiredState)) {
      return current;
    }
    try {
      const next = await putWorkbenchWidgetState(normalizedWidgetId, {
        base_revision: current?.revision ?? 0,
        widget_type: 'redeven.terminal',
        state: desiredState,
      });
      applyRuntimeWidgetState(next);
      return next;
    } catch (error) {
      if (retry && error instanceof WorkbenchWidgetStateConflictError) {
        const latestSnapshot = await getWorkbenchLayoutSnapshot();
        applyRuntimeSnapshot(latestSnapshot);
        const latest = latestSnapshot.widget_states.find((state) => state.widget_id === normalizedWidgetId);
        if (latest?.widget_type === 'redeven.terminal' && latest.state.kind === 'terminal') {
          const latestDesiredState = buildDesiredState(latest.state);
          if (runtimeWorkbenchWidgetStateDataEqual(latest.state, latestDesiredState)) {
            return latest;
          }
        }
        return putSharedTerminalState(normalizedWidgetId, buildDesiredState, false);
      }
      throw error;
    }
  };

  const persistLocalTerminalPanelState = (
    widgetId: string,
    sessionIds: readonly string[],
    activeSessionId: string | null,
  ) => {
    const normalizedWidgetId = compact(widgetId);
    if (!normalizedWidgetId) {
      return;
    }
    const uniqueSessionIds = Array.from(new Set(sessionIds.map((sessionId) => compact(sessionId)).filter(Boolean)));
    const normalizedActiveSessionId = compact(activeSessionId);
    const nextState: RedevenWorkbenchTerminalPanelState = {
      sessionIds: uniqueSessionIds,
      activeSessionId: normalizedActiveSessionId && uniqueSessionIds.includes(normalizedActiveSessionId)
        ? normalizedActiveSessionId
        : null,
    };
    setInstanceState((previous) => {
      const current = previous.terminalPanelsByWidgetId[normalizedWidgetId] ?? EMPTY_TERMINAL_PANEL_STATE;
      if (sameTerminalPanelState(current, nextState)) {
        return previous;
      }
      return {
        ...previous,
        terminalPanelsByWidgetId: {
          ...previous.terminalPanelsByWidgetId,
          [normalizedWidgetId]: nextState,
        },
      };
    });
  };

  const workbenchInstancesContextValue: EnvWorkbenchInstancesContextValue = {
    moveTerminal: async move => {
      const catalog = terminalCatalog?.viewCatalog;
      if (!catalog?.ready() || catalog.pending() || catalog.error() || terminalWidgetClosing(move.source) || terminalWidgetClosing(move.destination)) throw new Error(i18n.t('terminalPlacement.unavailable'));
      const fence = captureTerminalMutationFence();
      const states = await moveWorkbenchTerminalSession(move, runtimeWidgetStateById()[move.source]?.revision ?? 0,
        runtimeWidgetStateById()[move.destination]?.revision ?? 0, catalog.ownerOf(move.sessionId), catalog.views().find(view => view.id === move.targetView)?.revision);
      if (!terminalMutationFenceIsCurrent(fence)) return;
      batch(() => states.forEach(applyRuntimeWidgetState));
      if (workbenchInstancesContextValue.focusTerminalWidget(move.destination)) terminalCatalog?.navigation?.open({ widgetId: move.destination, sessionId: move.sessionId });
    },
    terminalWidgets: createMemo(() => {
      const widgets = workbenchState().widgets.filter(widget => widget.type === 'redeven.terminal');
      const titles = widgets.map(widget => widget.title || i18n.t('terminal.title'));
      return widgets.map((widget, index) => ({
        id: widget.id,
        title: titles.indexOf(titles[index]) === titles.lastIndexOf(titles[index]) ? titles[index] : `${titles[index]} · ${index + 1}`,
        sessionIds: runtimeTerminalSessionIds(widget.id),
      }));
    }),
    focusTerminalWidget: id => {
      const api = surfaceApi();
      const target = api?.findWidgetById(id);
      if (!api || target?.type !== 'redeven.terminal' || terminalWidgetClosing(id)) return false;
      api.focusWidget(target, { centerViewport: !isWorkbenchWidgetProjectedVisible(target, workbenchState().viewport, resolveCanvasFrameSize()) });
      return true;
    },
    latestWidgetIdByType: createMemo(() => instanceState().latestWidgetIdByType),
    markLatestWidget: (type, widgetId) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      setInstanceState((previous) => {
        if (previous.latestWidgetIdByType[type] === normalizedWidgetId) {
          return previous;
        }
        return {
          ...previous,
          latestWidgetIdByType: {
            ...previous.latestWidgetIdByType,
            [type]: normalizedWidgetId,
          },
        };
      });
    },
    terminalPanelState: (widgetId) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return EMPTY_TERMINAL_PANEL_STATE;
      }
      const sessionIds = uniqueTerminalMembers(workbenchInstancesContextValue.terminalWidgets(), normalizedWidgetId);
      const local = instanceState().terminalPanelsByWidgetId[normalizedWidgetId] ?? EMPTY_TERMINAL_PANEL_STATE;
      const activeSessionId = local.activeSessionId && sessionIds.includes(local.activeSessionId)
        ? local.activeSessionId
        : local.activeSessionId === null && instanceState().terminalPanelsByWidgetId[normalizedWidgetId] ? null : sessionIds[0] ?? null;
      return {
        sessionIds,
        activeSessionId,
      };
    },
    terminalGeometryPreferences: (widgetId) => runtimeTerminalGeometryPreferences(compact(widgetId)),
    updateTerminalGeometryPreferences: async (widgetId, updater) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      const currentPreferences = runtimeTerminalGeometryPreferences(normalizedWidgetId);
      const nextPreferences = normalizeWorkbenchTerminalGeometryPreferences(updater(currentPreferences));
      if (sameTerminalGeometryPreferences(currentPreferences, nextPreferences)) {
        return;
      }
      await putSharedTerminalState(normalizedWidgetId, (latest) => ({
        kind: 'terminal',
        session_ids: latest.session_ids,
        font_size: nextPreferences.fontSize,
        font_family_id: nextPreferences.fontFamilyId,
      })).catch((error) => {
        console.warn('Failed to update workbench terminal geometry preferences:', error);
        throw error;
      });
    },
    updateTerminalPanelState: (widgetId, updater) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      const sharedSessionIds = runtimeTerminalSessionIds(normalizedWidgetId);
      const current = {
        sessionIds: sharedSessionIds,
        activeSessionId: instanceState().terminalPanelsByWidgetId[normalizedWidgetId]?.activeSessionId ?? null,
      };
      const next = updater(current);
      persistLocalTerminalPanelState(normalizedWidgetId, sharedSessionIds, next.activeSessionId);
    },
    createTerminalSession: async (widgetId, name, workingDir, groupId, useGroupLauncher) => {
      const generation = runtimeLayoutGeneration;
      const normalizedWidgetId = compact(widgetId);
      const normalizedGroupId = compact(groupId);
      const mutationFence = captureTerminalMutationFence();
      if (
        !normalizedWidgetId
        || !normalizedGroupId
        || !runtimeTerminalWidgetReady(normalizedWidgetId)
        || !terminalMutationFenceIsCurrent(mutationFence)
      ) {
        return null;
      }
      try {
        creatingTerminals.set(normalizedWidgetId, (creatingTerminals.get(normalizedWidgetId) ?? 0) + 1);
        const result = await createWorkbenchTerminalSession(normalizedWidgetId, {
          name: compact(name) || undefined,
          working_dir: normalizeAbsolutePath(workingDir) || undefined,
          group_id: normalizedGroupId,
          ...(useGroupLauncher ? {use_group_launcher: true} : {}),
        });
        if (
          !terminalMutationFenceIsCurrent(mutationFence)
          || terminalWidgetClosing(normalizedWidgetId)
          || !workbenchState().widgets.some((widget) => widget.id === normalizedWidgetId && widget.type === 'redeven.terminal')
        ) {
          return null;
        }
        applyRuntimeWidgetState(result.widget_state);
        const sessionId = compact(result.session.id);
        const nextSessionIds = result.widget_state.state.kind === 'terminal'
          ? result.widget_state.state.session_ids
          : runtimeTerminalSessionIds(normalizedWidgetId);
        if (sessionId) {
          persistLocalTerminalPanelState(normalizedWidgetId, nextSessionIds, sessionId);
        }
        return normalizeRuntimeTerminalSessionInfo(result.session);
      } catch (error) {
        if (!terminalMutationFenceIsCurrent(mutationFence)) {
          return null;
        }
        if (terminalWidgetClosing(normalizedWidgetId)) {
          return null;
        }
        console.warn('Failed to create workbench terminal session:', error);
        throw error;
      } finally {
        if (generation === runtimeLayoutGeneration) {
          const remaining = (creatingTerminals.get(normalizedWidgetId) ?? 1) - 1;
          if (remaining) creatingTerminals.set(normalizedWidgetId, remaining);
          else {
            creatingTerminals.delete(normalizedWidgetId);
            if (deferredTerminalRemovals.delete(normalizedWidgetId) && terminalMutationFenceIsCurrent(mutationFence)) requestWidgetRemoval(normalizedWidgetId);
          }
        }
      }
    },
    deleteTerminalSession: async (widgetId, sessionId) => {
      const normalizedWidgetId = compact(widgetId);
      const normalizedSessionId = compact(sessionId);
      const mutationFence = captureTerminalMutationFence();
      if (
        !normalizedWidgetId
        || !normalizedSessionId
        || !runtimeTerminalWidgetReady(normalizedWidgetId)
        || !terminalMutationFenceIsCurrent(mutationFence)
      ) {
        return;
      }
      try {
        const state = await deleteWorkbenchTerminalSession(normalizedWidgetId, normalizedSessionId);
        if (!terminalMutationFenceIsCurrent(mutationFence)) return;
        applyRuntimeWidgetState(state);
        const nextSessionIds = state.state.kind === 'terminal' ? state.state.session_ids : [];
        const currentActiveSessionId = instanceState().terminalPanelsByWidgetId[normalizedWidgetId]?.activeSessionId ?? null;
        persistLocalTerminalPanelState(
          normalizedWidgetId,
          nextSessionIds,
          currentActiveSessionId === normalizedSessionId ? null : currentActiveSessionId,
        );
      } catch (error) {
        if (!terminalMutationFenceIsCurrent(mutationFence)) return;
        console.warn('Failed to delete workbench terminal session:', error);
        throw error;
      }
    },
    registerTerminalViewport: (widgetId, sessionId, viewport) => {
      terminalVisualCoordinator.registerViewport(widgetId, sessionId, viewport);
    },
    registerTerminalSurface: (widgetId, sessionId, surface) => {
      terminalVisualCoordinator.registerSurface(widgetId, sessionId, surface);
    },
    terminalOpenRequest: (widgetId) => terminalOpenRequests()[compact(widgetId)] ?? null,
    dispatchTerminalOpenRequest: (request) => {
      queueTerminalOpenRequest(request);
    },
    consumeTerminalOpenRequest: (requestId) => {
      const normalizedRequestId = compact(requestId);
      if (!normalizedRequestId) {
        return;
      }
      setPendingTerminalOpenRequests((previous) => {
        let changed = false;
        const next: Record<string, WorkbenchOpenTerminalRequest> = {};
        for (const [widgetId, request] of Object.entries(previous)) {
          if (request.requestId === normalizedRequestId) {
            changed = true;
            continue;
          }
          next[widgetId] = request;
        }
        return changed ? next : previous;
      });
      setTerminalOpenRequests((previous) => {
        let changed = false;
        const next: Record<string, WorkbenchOpenTerminalRequest> = {};
        for (const [widgetId, request] of Object.entries(previous)) {
          if (request.requestId === normalizedRequestId) {
            changed = true;
            continue;
          }
          next[widgetId] = request;
        }
        return changed ? next : previous;
      });
    },
    fileBrowserOpenRequest: (widgetId) => fileBrowserOpenRequests()[compact(widgetId)] ?? null,
    dispatchFileBrowserOpenRequest: (request) => {
      setFileBrowserOpenRequests((previous) => ({
        ...previous,
        [request.widgetId]: request,
      }));
    },
    consumeFileBrowserOpenRequest: (requestId) => {
      const normalizedRequestId = compact(requestId);
      if (!normalizedRequestId) {
        return;
      }
      setFileBrowserOpenRequests((previous) => {
        let changed = false;
        const next: Record<string, WorkbenchOpenFileBrowserRequest> = {};
        for (const [widgetId, request] of Object.entries(previous)) {
          if (request.requestId === normalizedRequestId) {
            changed = true;
            continue;
          }
          next[widgetId] = request;
        }
        return changed ? next : previous;
      });
    },
    updateFileBrowserPath: (widgetId, path, rootId) => {
      const normalizedWidgetId = compact(widgetId);
      const normalizedPath = normalizeAbsolutePath(path);
      const normalizedRootId = compact(rootId ?? '');
      if (!normalizedWidgetId || !normalizedPath) {
        return;
      }
      setFileBrowserCommittedPaths((previous) => (
        previous[normalizedWidgetId] === normalizedPath
          ? previous
          : { ...previous, [normalizedWidgetId]: normalizedPath }
      ));
      updateWidgetTitle(normalizedWidgetId, buildWorkbenchFileBrowserTitle({
        path: normalizedPath,
        prefix: filesFallbackTitle(),
      }));
      if (!runtimeLayoutReady() || !runtimeWidgetExists(normalizedWidgetId, 'redeven.files')) {
        return;
      }
      void putSharedWidgetState(normalizedWidgetId, 'redeven.files', {
        kind: 'files',
        current_path: normalizedPath,
        ...(normalizedRootId ? { root_id: normalizedRootId } : {}),
      });
    },
    gitDiffTarget: (widgetId) => {
      const state = runtimeSnapshot().widget_states.find((entry) => entry.widget_id === widgetId);
      return state?.state.kind === 'git_diff' ? state.state.diff : null;
    },
    previewItem: (widgetId) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return null;
      }
      return runtimePreviewItemsByWidgetId()[normalizedWidgetId] ?? null;
    },
    pendingSyncedPreviewItem: (widgetId) => pendingSyncedPreviewItems()[compact(widgetId)] ?? null,
    setPendingSyncedPreviewItem: (widgetId, item) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      setPendingSyncedPreviewItems((previous) => {
        const next = { ...previous };
        if (item) {
          next[normalizedWidgetId] = item;
        } else {
          delete next[normalizedWidgetId];
        }
        return next;
      });
    },
    updatePreviewItem: (widgetId, item) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      setInstanceState((previous) => {
        const current = previous.previewItemsByWidgetId[normalizedWidgetId] ?? null;
        if (samePreviewItem(current, item)) {
          return previous;
        }
        const nextPreviewItemsByWidgetId = { ...previous.previewItemsByWidgetId };
        if (item) {
          nextPreviewItemsByWidgetId[normalizedWidgetId] = item;
        } else {
          delete nextPreviewItemsByWidgetId[normalizedWidgetId];
        }
        return {
          ...previous,
          previewItemsByWidgetId: nextPreviewItemsByWidgetId,
        };
      });
      if (item) {
        updateWidgetTitle(normalizedWidgetId, buildWorkbenchFilePreviewTitle(item, previewFallbackTitle()));
      } else {
        updateWidgetTitle(normalizedWidgetId, previewFallbackTitle());
      }
      if (!runtimeLayoutReady() || !runtimeWidgetExists(normalizedWidgetId, 'redeven.preview')) {
        return;
      }
      const previewItem: RuntimeWorkbenchPreviewItem | null = item
        ? {
          id: compact(item.id) || item.path,
          type: 'file',
          path: item.path,
          name: compact(item.name) || basenameFromAbsolutePath(item.path) || fileFallbackName(),
          ...(typeof item.size === 'number' ? { size: item.size } : {}),
        }
        : null;
      void putSharedWidgetState(normalizedWidgetId, 'redeven.preview', {
        kind: 'preview',
        item: previewItem,
      });
    },
    previewOpenRequest: (widgetId) => previewOpenRequests()[compact(widgetId)] ?? null,
    dispatchPreviewOpenRequest: (request) => {
      setPreviewOpenRequests((previous) => ({
        ...previous,
        [request.widgetId]: request,
      }));
    },
    consumePreviewOpenRequest: (requestId) => {
      const normalizedRequestId = compact(requestId);
      if (!normalizedRequestId) {
        return;
      }
      setPreviewOpenRequests((previous) => {
        let changed = false;
        const next: Record<string, WorkbenchOpenFilePreviewRequest> = {};
        for (const [widgetId, request] of Object.entries(previous)) {
          if (request.requestId === normalizedRequestId) {
            changed = true;
            continue;
          }
          next[widgetId] = request;
        }
        return changed ? next : previous;
      });
    },
    registerWidgetRemoveGuard: (widgetId, guard) => {
      const normalizedWidgetId = compact(widgetId);
      if (!normalizedWidgetId) {
        return;
      }
      setWidgetRemoveGuards((previous) => {
        const next = { ...previous };
        if (guard) {
          next[normalizedWidgetId] = guard;
        } else {
          delete next[normalizedWidgetId];
        }
        return next;
      });
    },
    pluginSurfaceState: (widgetId) => {
      const state = runtimeWidgetStateById()[compact(widgetId)];
      return state?.widget_type === 'redeven.plugin' && state.state.kind === 'plugin'
        ? state.state
        : null;
    },
    registerPluginSurfaceClose: (widgetId, close) => {
      const normalizedWidgetID = compact(widgetId);
      if (!normalizedWidgetID) return;
      if (close) pluginSurfaceCloseByWidgetID.set(normalizedWidgetID, close);
      else pluginSurfaceCloseByWidgetID.delete(normalizedWidgetID);
    },
    removeWidget,
    requestWidgetRemoval,
    updateWidgetTitle,
  } as const;

  onCleanup(() => {
    cancelCanvasScaleAnimation();
    cancelLayoutInteractionVisualSettle();
    cancelRenderTransactionFrames();
    renderTransactionToken += 1;
    setRenderTransactionReason(null);
    while (surfaceLayoutInteractionReleases.length > 0) {
      surfaceLayoutInteractionReleases.pop()?.();
    }
    surfaceViewportInteractionRelease?.();
    surfaceViewportInteractionRelease = null;
    terminalVisualCoordinator.dispose();
    for (const pendingRemoval of pendingWidgetRemovalTimers.values()) {
      globalThis.clearTimeout(pendingRemoval.timer);
      pendingRemoval.releaseInteraction();
    }
    pendingWidgetRemovalTimers.clear();
  });

  return (
    <WorkbenchPluginSurfaceContext.Provider value={props.pluginSurfaceHost}>
      <EnvWorkbenchInstancesContext.Provider value={workbenchInstancesContextValue}>
        <div
        class={`redeven-workbench-page relative h-full min-h-0 overflow-hidden${layoutInteractionVisualActive() ? ' is-layout-interacting' : ''}`}
        data-testid="redeven-workbench-page"
        data-redeven-workbench-layout-interacting={layoutInteractionVisualActive() ? 'true' : 'false'}
        data-redeven-workbench-render-transaction={renderTransactionReason() ?? undefined}
      >
        <div ref={setSurfaceHost} class="h-full min-h-0" inert={!runtimeLayoutReady()} aria-hidden={!runtimeLayoutReady() ? 'true' : undefined}>
          <RedevenWorkbenchSurface
            state={workbenchState}
            setState={setSurfaceWorkbenchState}
            enableKeyboard={props.inputEnabled !== false && runtimeLayoutReady()}
            widgetActivationMode="after-paint"
            onWidgetActivationEvent={createUIPresentationEventRecorder({
              surface: 'workbench',
              source: 'widget-activation',
              target: (widgetId) => widgetId ?? 'none',
            })}
            widgetDefinitions={localizedWorkbenchWidgetDefinitions()}
            filterBarWidgetTypes={redevenWorkbenchFilterBarWidgetTypes}
            resolveContextMenuItems={resolveWorkbenchContextMenuItems}
            onApiReady={setSurfaceApi}
            onDockItemClick={handleWorkbenchDockItemClick}
            dockActions={props.dockActions}
            dockCustomization={props.dockCustomization}
            dockItems={props.dockItems}
            registerExternalDockDragController={props.registerExternalDockDragController}
            onRequestDelete={requestWidgetRemoval}
            onLayoutInteractionStart={beginSurfaceLayoutInteraction}
            onLayoutInteractionEnd={endSurfaceLayoutInteraction}
            onViewportInteractionPulse={pulseLayoutInteractionVisual}
            onViewportInteractionStart={beginSurfaceViewportInteraction}
            onViewportInteractionEnd={endSurfaceViewportInteraction}
          />
        </div>
        <Show when={layoutError()}>
          {(error) => <div class="absolute left-1/2 top-4 z-30 flex max-w-[90%] -translate-x-1/2 items-center gap-3 rounded-lg border bg-background px-4 py-3 shadow-lg" role="status" data-workbench-layout-error={error()}>
            <span class="text-[length:var(--floe-type-body)]">{i18n.t(`uiCopy.plugin.continuity.${error()}Layout`)}</span>
            <Button size="sm" onClick={() => error() === 'load' ? setLayoutLoadAttempt((n) => n + 1) : setLayoutError(null)}>{i18n.t('common.actions.retry')}</Button>
          </div>}
        </Show>
        <Show when={pluginPlacementState()}>
          {(request) => <div class="absolute bottom-20 left-1/2 z-30 flex max-w-[90%] -translate-x-1/2 items-center gap-3 rounded-lg border bg-background px-4 py-3 shadow-lg" role="status" data-workbench-plugin-placement>
            <span class="text-[length:var(--floe-type-body)]">{i18n.t(request().pending ? 'uiCopy.plugin.continuity.placing' : 'uiCopy.plugin.continuity.placementFailed')}</span>
            <Show when={!request().pending}>
              <Button size="sm" onClick={() => void pluginSurfaceController.open(request().target, request().placement).catch(props.pluginSurfaceHost?.onRetirementError)}>{i18n.t('common.actions.retry')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setPluginPlacementState(null)}>{i18n.t('common.actions.cancel')}</Button>
            </Show>
          </div>}
        </Show>
        <RedevenWorkbenchHudActions
          mount={workbenchHudMount}
          selectedWidget={selectedWidget}
          onMinimizeCanvasScale={minimizeCanvasScale}
          onFitSelectedWidget={fitSelectedWidgetToViewport}
        />
        <Show when={removalTarget()} keyed>{target => <ConfirmDialog open variant="destructive" title={i18n.t('terminalPlacement.remove', { title: target.title })}
          bodyDescription={i18n.t('terminalPlacement.consequence', { count: target.count })} confirmText={i18n.t('terminalPlacement.end')}
          onOpenChange={open => { if (!open) setRemovalTarget(null); }} onConfirm={() => { setRemovalTarget(null); requestWidgetRemoval(target.id, target.revision); }} />}</Show>
        <Show when={(!runtimeLayoutReady() || !surfaceApi()) && layoutError() !== 'load'}>
          <div class="absolute inset-0"><ActivityPageLoading /></div>
        </Show>
        </div>
      </EnvWorkbenchInstancesContext.Provider>
    </WorkbenchPluginSurfaceContext.Provider>
  );
}
