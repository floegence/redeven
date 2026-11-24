import {
  createDefaultWorkbenchState,
  sanitizeWorkbenchState,
  WORKBENCH_BACKGROUND_MATERIALS,
  WORKBENCH_DEFAULT_BACKGROUND_MATERIAL,
  WORKBENCH_DEFAULT_REGION_FILL,
  WORKBENCH_DEFAULT_STICKY_NOTE_COLOR,
  WORKBENCH_DEFAULT_TEXT_COLOR,
  WORKBENCH_DEFAULT_TEXT_FONT,
  WORKBENCH_REGION_FILL_OPTIONS,
  WORKBENCH_STICKY_NOTE_COLORS,
  WORKBENCH_TEXT_COLOR_OPTIONS,
  WORKBENCH_TEXT_FONT_OPTIONS,
  type WorkbenchAnnotationItem,
  type WorkbenchBackgroundLayer,
  type WorkbenchDockToolId,
  type WorkbenchInteractionMode,
  type WorkbenchSelection,
  type WorkbenchStickyNoteColor,
  type WorkbenchStickyNoteItem,
  type WorkbenchTextAnnotationAlign,
  type WorkbenchThemeId,
  type WorkbenchState,
  type WorkbenchWidgetDefinition,
} from '@floegence/floe-webapp-core/workbench';

import { normalizeWorkbenchTheme } from './workbenchTheme';
import {
  normalizeTerminalFontFamilyId,
  normalizeTerminalFontSize,
} from '../services/terminalGeometry';

export const REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE = 0.45;
export const REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_FONT_SIZE = 100;
export const REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_WIDTH = 640;
export const REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_HEIGHT = 160;
const WORKBENCH_INTERACTION_MODES = new Set(['work', 'annotation', 'background']);
const WORKBENCH_TEXT_ALIGNMENTS = new Set(['left', 'center', 'right']);
const WORKBENCH_STICKY_NOTE_COLOR_SET = new Set<string>(WORKBENCH_STICKY_NOTE_COLORS);
const WORKBENCH_TEXT_COLOR_SET = new Set<string>(WORKBENCH_TEXT_COLOR_OPTIONS);
const WORKBENCH_REGION_FILL_SET = new Set<string>(WORKBENCH_REGION_FILL_OPTIONS);
const WORKBENCH_BACKGROUND_MATERIAL_SET = new Set<string>(WORKBENCH_BACKGROUND_MATERIALS);
const WORKBENCH_TEXT_FONT_FAMILY_SET = new Set<string>(
  WORKBENCH_TEXT_FONT_OPTIONS.map((option) => option.fontFamily),
);

export type RuntimeWorkbenchLayoutWidget = Readonly<{
  widget_id: string;
  widget_type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  created_at_unix_ms: number;
}>;

export type RuntimeWorkbenchLayoutSnapshot = Readonly<{
  seq: number;
  revision: number;
  updated_at_unix_ms: number;
  widgets: RuntimeWorkbenchLayoutWidget[];
  widget_states: RuntimeWorkbenchWidgetState[];
  sticky_notes: WorkbenchStickyNoteItem[];
  annotations: WorkbenchAnnotationItem[];
  background_layers: WorkbenchBackgroundLayer[];
}>;

export type RuntimeWorkbenchLayoutEvent = Readonly<{
  seq: number;
  type: string;
  created_at_unix_ms: number;
  payload: RuntimeWorkbenchLayoutSnapshot | RuntimeWorkbenchWidgetState;
}>;

export type RuntimeWorkbenchLayoutPutRequest = Readonly<{
  base_revision: number;
  widgets: RuntimeWorkbenchLayoutWidget[];
  sticky_notes: WorkbenchStickyNoteItem[];
  annotations: WorkbenchAnnotationItem[];
  background_layers: WorkbenchBackgroundLayer[];
}>;

export type RuntimeWorkbenchOpenPreviewStrategy =
  | 'same_file_or_create'
  | 'focus_latest_or_create'
  | 'create_new';

export type RuntimeWorkbenchPreviewItem = Readonly<{
  id: string;
  type: 'file';
  path: string;
  name: string;
  size?: number;
}>;

export type RuntimeWorkbenchOpenPreviewViewportHint = Readonly<{
  center_x?: number;
  center_y?: number;
  default_width?: number;
  default_height?: number;
}>;

export type RuntimeWorkbenchOpenPreviewRequest = Readonly<{
  request_id?: string;
  item: RuntimeWorkbenchPreviewItem;
  open_strategy?: RuntimeWorkbenchOpenPreviewStrategy;
  viewport?: RuntimeWorkbenchOpenPreviewViewportHint;
}>;

export type RuntimeWorkbenchGitDiffTarget = Readonly<{
  repoRootPath: string;
  workspaceSection: 'staged' | 'unstaged' | 'untracked' | 'conflicted';
  path?: string;
  oldPath?: string;
  newPath?: string;
  changeType?: string;
}>;

export type RuntimeWorkbenchOpenGitDiffRequest = Readonly<{
  diff: RuntimeWorkbenchGitDiffTarget;
  viewport?: RuntimeWorkbenchOpenPreviewViewportHint;
}>;
export type RuntimeWorkbenchOpenGitDiffResponse = Omit<RuntimeWorkbenchOpenPreviewResponse, 'request_id'>;

export type RuntimeWorkbenchWidgetStateData =
  | Readonly<{ kind: 'git_diff'; diff: RuntimeWorkbenchGitDiffTarget }>
  | Readonly<{ kind: 'files'; current_path: string; root_id?: string }>
  | Readonly<{ kind: 'terminal'; session_ids: string[]; font_size?: number; font_family_id?: string }>
  | Readonly<{ kind: 'preview'; item: RuntimeWorkbenchPreviewItem | null }>
  | RuntimeWorkbenchPluginWidgetState;

export type RuntimeWorkbenchPluginWidgetState = Readonly<{
  kind: 'plugin';
  plugin_instance_id: string;
  plugin_id: string;
  surface_id: string;
  display_name: string;
  expected_management_revision: number;
}>;

export type RuntimeWorkbenchOpenPluginRequest = Readonly<{
  state: RuntimeWorkbenchPluginWidgetState;
  viewport?: RuntimeWorkbenchOpenPreviewViewportHint;
}>;

export type RuntimeWorkbenchOpenPluginResponse = Readonly<{
  widget_id: string;
  created: boolean;
  snapshot: RuntimeWorkbenchLayoutSnapshot;
  widget_state: RuntimeWorkbenchWidgetState;
}>;

export type RuntimeWorkbenchWidgetState = Readonly<{
  widget_id: string;
  widget_type: string;
  revision: number;
  updated_at_unix_ms: number;
  state: RuntimeWorkbenchWidgetStateData;
}>;

export type RuntimeWorkbenchWidgetStatePutRequest = Readonly<{
  base_revision: number;
  widget_type: string;
  state: RuntimeWorkbenchWidgetStateData;
}>;

export type RuntimeWorkbenchOpenPreviewResponse = Readonly<{
  request_id: string;
  widget_id: string;
  created: boolean;
  snapshot: RuntimeWorkbenchLayoutSnapshot;
  widget_state: RuntimeWorkbenchWidgetState;
}>;

export type RuntimeWorkbenchTerminalCreateSessionRequest = Readonly<{
  use_group_launcher?: boolean;
  name?: string;
  working_dir?: string;
  group_id: string;
}>;

export type RuntimeWorkbenchTerminalForegroundCommandInfo = Readonly<{
  phase: 'unknown' | 'idle' | 'running';
  display_name: string;
  revision: number;
  updated_at_ms: number;
}>;

export type RuntimeWorkbenchTerminalOutputActivityInfo = Readonly<{
  phase: 'unknown' | 'streaming' | 'settled';
  revision: number;
  updated_at_ms: number;
}>;

export type RuntimeWorkbenchTerminalSessionInfo = Readonly<{
  custom_title?: string;
  conversation?: import('../protocol/redeven_v1/sdk/terminal').TerminalAgentConversation;
  id: string;
  group_id: string;
  name: string;
  working_dir: string;
  created_at_ms: number;
  last_active_at_ms: number;
  is_active: boolean;
  foreground_command: RuntimeWorkbenchTerminalForegroundCommandInfo;
  output_activity?: RuntimeWorkbenchTerminalOutputActivityInfo;
}>;

export type RuntimeWorkbenchTerminalCreateSessionResponse = Readonly<{
  session: RuntimeWorkbenchTerminalSessionInfo;
  widget_state: RuntimeWorkbenchWidgetState;
}>;

export type RuntimeWorkbenchTerminalWidgetSessionCloseFailure = Readonly<{
  session_id: string;
  error: string;
}>;

export type RuntimeWorkbenchTerminalWidgetSessionsCloseResponse = Readonly<{
  widget_state: RuntimeWorkbenchWidgetState;
  accepted_session_ids: string[];
  failed_sessions: RuntimeWorkbenchTerminalWidgetSessionCloseFailure[];
}>;

export type PersistedWorkbenchLocalState = Readonly<{
  version: 5;
  locked: boolean;
  theme: WorkbenchThemeId;
  mode: WorkbenchInteractionMode;
  activeTool: WorkbenchDockToolId;
}>;

const EMPTY_RUNTIME_WORKBENCH_LAYOUT_SNAPSHOT: RuntimeWorkbenchLayoutSnapshot = {
  seq: 0,
  revision: 0,
  updated_at_unix_ms: 0,
  widgets: [],
  widget_states: [],
  sticky_notes: [],
  annotations: [],
  background_layers: [],
};

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback = 0): number {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizeWorkbenchInteractionMode(value: unknown, fallback: WorkbenchInteractionMode = 'work'): WorkbenchInteractionMode {
  const mode = compact(value);
  return WORKBENCH_INTERACTION_MODES.has(mode) ? mode as WorkbenchInteractionMode : fallback;
}

function normalizeWorkbenchDockToolId(value: unknown, fallback: WorkbenchDockToolId = 'select'): WorkbenchDockToolId {
  return compact(value) as WorkbenchDockToolId || fallback;
}

function normalizeStickyNoteColor(value: unknown): WorkbenchStickyNoteColor {
  const color = compact(value);
  return WORKBENCH_STICKY_NOTE_COLOR_SET.has(color)
    ? color as WorkbenchStickyNoteColor
    : WORKBENCH_DEFAULT_STICKY_NOTE_COLOR;
}

function normalizeTextAlignment(value: unknown): WorkbenchTextAnnotationAlign {
  const align = compact(value);
  return WORKBENCH_TEXT_ALIGNMENTS.has(align) ? align as WorkbenchTextAnnotationAlign : 'left';
}

function normalizeFiniteDimension(value: unknown, fallback: number): number {
  const dimension = finiteNumber(value, fallback);
  return Number.isFinite(dimension) && dimension > 0 ? dimension : fallback;
}

function normalizeWorkbenchTextFontFamily(value: unknown): string {
  const fontFamily = compact(value);
  return WORKBENCH_TEXT_FONT_FAMILY_SET.has(fontFamily)
    ? fontFamily
    : WORKBENCH_DEFAULT_TEXT_FONT.fontFamily;
}

function normalizeWorkbenchTextColor(value: unknown): string {
  const color = compact(value);
  return WORKBENCH_TEXT_COLOR_SET.has(color) ? color : WORKBENCH_DEFAULT_TEXT_COLOR;
}

function normalizeWorkbenchRegionFill(value: unknown): string {
  const fill = compact(value);
  return WORKBENCH_REGION_FILL_SET.has(fill) ? fill : WORKBENCH_DEFAULT_REGION_FILL;
}

function normalizeLayerTimestamp(value: unknown): number {
  return Math.max(0, Math.trunc(finiteNumber(value, 0)));
}

function normalizeRuntimeWorkbenchLayoutWidget(value: unknown): RuntimeWorkbenchLayoutWidget | null {
  if (!isRecord(value)) {
    return null;
  }
  const widgetID = compact(value.widget_id);
  const widgetType = compact(value.widget_type);
  const width = finiteNumber(value.width, NaN);
  const height = finiteNumber(value.height, NaN);
  const x = finiteNumber(value.x, NaN);
  const y = finiteNumber(value.y, NaN);
  const zIndex = Math.max(0, Math.trunc(finiteNumber(value.z_index, NaN)));
  const createdAt = Math.max(0, Math.trunc(finiteNumber(value.created_at_unix_ms, 0)));
  if (!widgetID || !widgetType || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return {
    widget_id: widgetID,
    widget_type: widgetType,
    x,
    y,
    width,
    height,
    z_index: zIndex,
    created_at_unix_ms: createdAt,
  };
}

function normalizeAbsolutePath(value: unknown): string {
  let path = compact(value);
  if (!path || !path.startsWith('/')) {
    return '';
  }
  while (path.includes('//')) {
    path = path.replaceAll('//', '/');
  }
  if (path.length > 1) {
    path = path.replace(/\/+$/g, '');
  }
  return path.length <= 4096 ? path : '';
}

function normalizeRootID(value: unknown): string {
  const rootId = compact(value);
  return rootId.length <= 4096 ? rootId : '';
}

function basenameFromPath(path: string): string {
  const normalized = normalizeAbsolutePath(path);
  if (!normalized || normalized === '/') return '';
  const parts = normalized.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

function normalizePreviewItem(value: unknown): RuntimeWorkbenchPreviewItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const path = normalizeAbsolutePath(value.path);
  if (!path) {
    return null;
  }
  const type = compact(value.type) || 'file';
  if (type !== 'file') {
    return null;
  }
  const sizeValue = Number(value.size);
  const size = Number.isFinite(sizeValue) && sizeValue >= 0 ? Math.floor(sizeValue) : undefined;
  return {
    id: compact(value.id) || path,
    type: 'file',
    path,
    name: compact(value.name) || basenameFromPath(path) || 'File',
    ...(typeof size === 'number' ? { size } : {}),
  };
}

function normalizeRuntimeWorkbenchGitDiffTarget(value: unknown): RuntimeWorkbenchGitDiffTarget | null {
  if (!isRecord(value) || typeof value.repoRootPath !== 'string' || !value.repoRootPath.startsWith('/') || value.repoRootPath.includes('\0') || value.repoRootPath.length > 4096) return null;
  if (!['staged', 'unstaged', 'untracked', 'conflicted'].includes(String(value.workspaceSection))) return null;
  if (value.changeType != null && (typeof value.changeType !== 'string' || value.changeType.length > 32)) return null;
  const paths = [value.path, value.oldPath, value.newPath];
  if (!paths.some((path) => typeof path === 'string' && path.length > 0)) return null;
  if (paths.some((path) => path != null && (typeof path !== 'string' || path.startsWith('/') || path.includes('\0') || path.split('/').includes('..') || path.length > 4096))) return null;
  return {
    repoRootPath: value.repoRootPath,
    workspaceSection: value.workspaceSection as RuntimeWorkbenchGitDiffTarget['workspaceSection'],
    ...(value.path ? { path: String(value.path) } : {}),
    ...(value.oldPath ? { oldPath: String(value.oldPath) } : {}),
    ...(value.newPath ? { newPath: String(value.newPath) } : {}),
    ...(typeof value.changeType === 'string' ? { changeType: value.changeType } : {}),
  };
}

function normalizeRuntimeWorkbenchWidgetStateData(
  widgetType: string,
  value: unknown,
): RuntimeWorkbenchWidgetStateData | null {
  if (!isRecord(value)) {
    return null;
  }
  const kind = compact(value.kind);
  if (widgetType === 'redeven.git-diff' && kind === 'git_diff') {
    const diff = normalizeRuntimeWorkbenchGitDiffTarget(value.diff);
    return diff ? { kind: 'git_diff', diff } : null;
  }
  if (widgetType === 'redeven.files' && (!kind || kind === 'files')) {
    const currentPath = normalizeAbsolutePath(value.current_path);
    const rootId = normalizeRootID(value.root_id);
    return currentPath ? {
      kind: 'files',
      current_path: currentPath,
      ...(rootId ? { root_id: rootId } : {}),
    } : null;
  }
  if (widgetType === 'redeven.terminal' && (!kind || kind === 'terminal')) {
    const sessionIds = Array.isArray(value.session_ids)
      ? Array.from(new Set(value.session_ids.map((entry) => compact(entry)).filter(Boolean)))
      : [];
    const fontSize = 'font_size' in value ? normalizeTerminalFontSize(value.font_size) : undefined;
    const fontFamilyId = 'font_family_id' in value ? normalizeTerminalFontFamilyId(value.font_family_id) : undefined;
    return {
      kind: 'terminal',
      session_ids: sessionIds,
      ...(typeof fontSize === 'number' ? { font_size: fontSize } : {}),
      ...(fontFamilyId ? { font_family_id: fontFamilyId } : {}),
    };
  }
  if (widgetType === 'redeven.preview' && (!kind || kind === 'preview')) {
    return { kind: 'preview', item: normalizePreviewItem(value.item) };
  }
  if (widgetType === 'redeven.plugin' && kind === 'plugin') {
    const allowedFields = new Set([
      'kind',
      'plugin_instance_id',
      'plugin_id',
      'surface_id',
      'display_name',
      'expected_management_revision',
    ]);
    if (Object.keys(value).some((field) => !allowedFields.has(field))) return null;
    const pluginInstanceID = compact(value.plugin_instance_id);
    const pluginID = compact(value.plugin_id);
    const surfaceID = compact(value.surface_id);
    const displayName = compact(value.display_name);
    const expectedManagementRevision = finiteNumber(value.expected_management_revision, 0);
    if (
      !pluginInstanceID
      || pluginInstanceID.length > 256
      || !pluginID
      || pluginID.length > 256
      || !surfaceID
      || surfaceID.length > 256
      || !displayName
      || displayName.length > 512
      || expectedManagementRevision <= 0
      || !Number.isSafeInteger(expectedManagementRevision)
    ) {
      return null;
    }
    return {
      kind: 'plugin',
      plugin_instance_id: pluginInstanceID,
      plugin_id: pluginID,
      surface_id: surfaceID,
      display_name: displayName,
      expected_management_revision: expectedManagementRevision,
    };
  }
  return null;
}

export function normalizeRuntimeWorkbenchWidgetState(value: unknown): RuntimeWorkbenchWidgetState | null {
  if (!isRecord(value)) {
    return null;
  }
  const widgetID = compact(value.widget_id);
  const widgetType = compact(value.widget_type);
  const state = normalizeRuntimeWorkbenchWidgetStateData(widgetType, value.state);
  if (!widgetID || !widgetType || !state) {
    return null;
  }
  return {
    widget_id: widgetID,
    widget_type: widgetType,
    revision: Math.max(0, Math.trunc(finiteNumber(value.revision, 0))),
    updated_at_unix_ms: Math.max(0, Math.trunc(finiteNumber(value.updated_at_unix_ms, 0))),
    state,
  };
}

function normalizeWorkbenchStickyNote(value: unknown): WorkbenchStickyNoteItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = compact(value.id);
  const x = finiteNumber(value.x, NaN);
  const y = finiteNumber(value.y, NaN);
  const width = finiteNumber(value.width, NaN);
  const height = finiteNumber(value.height, NaN);
  if (!id || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return {
    id,
    kind: 'sticky_note',
    title: typeof value.title === 'string' ? value.title : undefined,
    body: stringValue(value.body),
    color: normalizeStickyNoteColor(value.color),
    material: value.material === 'tab' || value.material === 'ruled' ? value.material : 'tint',
    x,
    y,
    width,
    height,
    z_index: Math.max(0, Math.trunc(finiteNumber(value.z_index, 0))),
    created_at_unix_ms: normalizeLayerTimestamp(value.created_at_unix_ms),
    updated_at_unix_ms: normalizeLayerTimestamp(value.updated_at_unix_ms),
  };
}

function normalizeWorkbenchAnnotation(value: unknown): WorkbenchAnnotationItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = compact(value.id);
  const x = finiteNumber(value.x, NaN);
  const y = finiteNumber(value.y, NaN);
  const width = finiteNumber(value.width, NaN);
  const height = finiteNumber(value.height, NaN);
  if (!id || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return {
    id,
    kind: 'text',
    text: stringValue(value.text),
    font_family: normalizeWorkbenchTextFontFamily(value.font_family),
    font_size: normalizeFiniteDimension(value.font_size, REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_FONT_SIZE),
    font_weight: Math.max(100, Math.min(900, Math.trunc(finiteNumber(value.font_weight, WORKBENCH_DEFAULT_TEXT_FONT.fontWeight)))),
    color: normalizeWorkbenchTextColor(value.color),
    align: normalizeTextAlignment(value.align),
    x,
    y,
    width,
    height,
    z_index: Math.max(0, Math.trunc(finiteNumber(value.z_index, 0))),
    created_at_unix_ms: normalizeLayerTimestamp(value.created_at_unix_ms),
    updated_at_unix_ms: normalizeLayerTimestamp(value.updated_at_unix_ms),
  };
}

function normalizeWorkbenchBackgroundLayer(value: unknown): WorkbenchBackgroundLayer | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = compact(value.id);
  const x = finiteNumber(value.x, NaN);
  const y = finiteNumber(value.y, NaN);
  const width = finiteNumber(value.width, NaN);
  const height = finiteNumber(value.height, NaN);
  if (!id || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const material = compact(value.material);
  return {
    id,
    name: compact(value.name),
    fill: normalizeWorkbenchRegionFill(value.fill),
    opacity: Math.max(0, Math.min(1, finiteNumber(value.opacity, 0.35))),
    material: WORKBENCH_BACKGROUND_MATERIAL_SET.has(material)
      ? material as WorkbenchBackgroundLayer['material']
      : WORKBENCH_DEFAULT_BACKGROUND_MATERIAL,
    x,
    y,
    width,
    height,
    z_index: Math.max(0, Math.trunc(finiteNumber(value.z_index, 0))),
    created_at_unix_ms: normalizeLayerTimestamp(value.created_at_unix_ms),
    updated_at_unix_ms: normalizeLayerTimestamp(value.updated_at_unix_ms),
  };
}

function sortLayerItems<T extends { id: string; z_index: number; created_at_unix_ms: number }>(
  items: readonly T[] | null | undefined,
): T[] {
  return [...(items ?? [])].sort((left, right) => {
    if (left.z_index !== right.z_index) {
      return left.z_index - right.z_index;
    }
    if (left.created_at_unix_ms !== right.created_at_unix_ms) {
      return left.created_at_unix_ms - right.created_at_unix_ms;
    }
    return left.id.localeCompare(right.id);
  });
}

function projectLayerItemsInStableOrder<T extends { id: string }>(
  runtimeItems: readonly T[] | null | undefined,
  existingItems: readonly T[] | null | undefined,
): T[] {
  const normalizedRuntimeItems = runtimeItems ?? [];
  const runtimeByID = new Map(normalizedRuntimeItems.map((item) => [item.id, item] as const));
  const visitedIDs = new Set<string>();
  const projected: T[] = [];

  for (const existing of existingItems ?? []) {
    const runtimeItem = runtimeByID.get(existing.id);
    if (!runtimeItem || visitedIDs.has(runtimeItem.id)) {
      continue;
    }
    visitedIDs.add(runtimeItem.id);
    projected.push(runtimeItem);
  }

  for (const runtimeItem of normalizedRuntimeItems) {
    if (visitedIDs.has(runtimeItem.id)) {
      continue;
    }
    visitedIDs.add(runtimeItem.id);
    projected.push(runtimeItem);
  }

  return projected;
}

export function createEmptyRuntimeWorkbenchLayoutSnapshot(): RuntimeWorkbenchLayoutSnapshot {
  return EMPTY_RUNTIME_WORKBENCH_LAYOUT_SNAPSHOT;
}

export function normalizeRuntimeWorkbenchLayoutSnapshot(value: unknown): RuntimeWorkbenchLayoutSnapshot {
  if (!isRecord(value)) {
    return EMPTY_RUNTIME_WORKBENCH_LAYOUT_SNAPSHOT;
  }
  const widgets = Array.isArray(value.widgets)
    ? value.widgets
      .map((widget) => normalizeRuntimeWorkbenchLayoutWidget(widget))
      .filter((widget): widget is RuntimeWorkbenchLayoutWidget => widget !== null)
      .sort((left, right) => {
        if (left.z_index !== right.z_index) {
          return left.z_index - right.z_index;
        }
        if (left.created_at_unix_ms !== right.created_at_unix_ms) {
          return left.created_at_unix_ms - right.created_at_unix_ms;
        }
        return left.widget_id.localeCompare(right.widget_id);
      })
    : [];
  const widgetStates = Array.isArray(value.widget_states)
    ? value.widget_states
      .map((state) => normalizeRuntimeWorkbenchWidgetState(state))
      .filter((state): state is RuntimeWorkbenchWidgetState => state !== null)
      .sort((left, right) => left.widget_id.localeCompare(right.widget_id))
    : [];
  const stickyNotes = Array.isArray(value.sticky_notes)
    ? sortLayerItems(value.sticky_notes
      .map((note) => normalizeWorkbenchStickyNote(note))
      .filter((note): note is WorkbenchStickyNoteItem => note !== null))
    : [];
  const annotations = Array.isArray(value.annotations)
    ? sortLayerItems(value.annotations
      .map((annotation) => normalizeWorkbenchAnnotation(annotation))
      .filter((annotation): annotation is WorkbenchAnnotationItem => annotation !== null))
    : [];
  const backgroundLayers = Array.isArray(value.background_layers)
    ? sortLayerItems(value.background_layers
      .map((layer) => normalizeWorkbenchBackgroundLayer(layer))
      .filter((layer): layer is WorkbenchBackgroundLayer => layer !== null))
    : [];
  return {
    seq: Math.max(0, Math.trunc(finiteNumber(value.seq, 0))),
    revision: Math.max(0, Math.trunc(finiteNumber(value.revision, 0))),
    updated_at_unix_ms: Math.max(0, Math.trunc(finiteNumber(value.updated_at_unix_ms, 0))),
    widgets,
    widget_states: widgetStates,
    sticky_notes: stickyNotes,
    annotations,
    background_layers: backgroundLayers,
  };
}

export function normalizeRuntimeWorkbenchLayoutEvent(value: unknown): RuntimeWorkbenchLayoutEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  const eventType = compact(value.type);
  const payload = eventType === 'widget_state.upserted'
    ? normalizeRuntimeWorkbenchWidgetState(value.payload) ?? normalizeRuntimeWorkbenchLayoutSnapshot(value.payload)
    : normalizeRuntimeWorkbenchLayoutSnapshot(value.payload);
  return {
    seq: Math.max(0, Math.trunc(finiteNumber(value.seq, 'seq' in payload ? payload.seq : 0))),
    type: eventType,
    created_at_unix_ms: Math.max(0, Math.trunc(finiteNumber(value.created_at_unix_ms, 0))),
    payload,
  };
}

export function normalizeRuntimeWorkbenchOpenPreviewResponse(value: unknown): RuntimeWorkbenchOpenPreviewResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const widgetID = compact(value.widget_id);
  const snapshot = normalizeRuntimeWorkbenchLayoutSnapshot(value.snapshot);
  const widgetState = normalizeRuntimeWorkbenchWidgetState(value.widget_state);
  if (
    !widgetID
    || !widgetState
    || widgetState.widget_id !== widgetID
    || widgetState.widget_type !== 'redeven.preview'
    || widgetState.state.kind !== 'preview'
    || !widgetState.state.item
    || !snapshot.widgets.some((widget) => widget.widget_id === widgetID && widget.widget_type === 'redeven.preview')
  ) {
    return null;
  }
  return {
    request_id: compact(value.request_id),
    widget_id: widgetID,
    created: Boolean(value.created),
    snapshot,
    widget_state: widgetState,
  };
}

export function normalizeRuntimeWorkbenchTerminalWidgetSessionsCloseResponse(
  value: unknown,
): RuntimeWorkbenchTerminalWidgetSessionsCloseResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const widgetState = normalizeRuntimeWorkbenchWidgetState(value.widget_state);
  if (!widgetState || widgetState.widget_type !== 'redeven.terminal' || widgetState.state.kind !== 'terminal') {
    return null;
  }
  const acceptedSessionIDs = Array.isArray(value.accepted_session_ids)
    ? Array.from(new Set(value.accepted_session_ids.map((entry) => compact(entry)).filter(Boolean)))
    : [];
  const failedSessions = Array.isArray(value.failed_sessions)
    ? value.failed_sessions
      .filter((entry): entry is Record<string, unknown> => isRecord(entry))
      .map((entry) => ({
        session_id: compact(entry.session_id),
        error: compact(entry.error),
      }))
      .filter((entry) => entry.session_id && entry.error)
    : [];
  return {
    widget_state: widgetState,
    accepted_session_ids: acceptedSessionIDs,
    failed_sessions: failedSessions,
  };
}

export function derivePersistedWorkbenchLocalState(state: WorkbenchState): PersistedWorkbenchLocalState {
  return {
    version: 5,
    locked: Boolean(state.locked),
    theme: normalizeWorkbenchTheme(state.theme),
    mode: normalizeWorkbenchInteractionMode(state.mode),
    activeTool: normalizeWorkbenchDockToolId(state.activeTool),
  };
}

export function sanitizePersistedWorkbenchLocalState(
  value: unknown,
  widgetDefinitions: readonly WorkbenchWidgetDefinition[],
): PersistedWorkbenchLocalState {
  const defaultState = createDefaultWorkbenchState(widgetDefinitions);
  const fallback = derivePersistedWorkbenchLocalState(defaultState);
  if (!isRecord(value)) {
    return fallback;
  }
  return {
    version: 5,
    locked: typeof value.locked === 'boolean' ? value.locked : fallback.locked,
    theme: normalizeWorkbenchTheme(value.theme, fallback.theme),
    mode: normalizeWorkbenchInteractionMode(value.mode, fallback.mode),
    activeTool: normalizeWorkbenchDockToolId(value.activeTool, fallback.activeTool),
  };
}

export function samePersistedWorkbenchLocalState(
  left: PersistedWorkbenchLocalState,
  right: PersistedWorkbenchLocalState,
): boolean {
  return left.locked === right.locked
    && left.theme === right.theme
    && left.mode === right.mode
    && left.activeTool === right.activeTool;
}

export function createWorkbenchOverviewViewport(args: Readonly<{
  widgets: readonly WorkbenchState['widgets'][number][];
  stickyNotes?: readonly WorkbenchStickyNoteItem[];
  annotations?: readonly WorkbenchAnnotationItem[];
  backgroundLayers?: readonly WorkbenchBackgroundLayer[];
  frameWidth: number;
  frameHeight: number;
  fallbackViewport?: WorkbenchState['viewport'];
}>): WorkbenchState['viewport'] {
  const frameWidth = finiteNumber(args.frameWidth, 0);
  const frameHeight = finiteNumber(args.frameHeight, 0);
  const fallbackViewport = args.fallbackViewport ?? {
    x: 0,
    y: 0,
    scale: REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
  };

  if (frameWidth <= 0 || frameHeight <= 0) {
    return {
      x: finiteNumber(fallbackViewport.x, 0),
      y: finiteNumber(fallbackViewport.y, 0),
      scale: REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
    };
  }

  const objects = [...args.widgets, ...(args.stickyNotes ?? []), ...(args.annotations ?? []), ...(args.backgroundLayers ?? [])];
  if (objects.length === 0) {
    return {
      x: frameWidth / 2,
      y: frameHeight / 2,
      scale: REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
    };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const widget of objects) {
    const left = finiteNumber(widget.x, 0);
    const top = finiteNumber(widget.y, 0);
    const right = left + Math.max(0, finiteNumber(widget.width, 0));
    const bottom = top + Math.max(0, finiteNumber(widget.height, 0));
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return {
      x: frameWidth / 2,
      y: frameHeight / 2,
      scale: REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
    };
  }

  // Reserve space for the HUD and Dock while keeping a compact scene readable.
  const horizontalPadding = 64;
  const topPadding = 64;
  const bottomPadding = 96;
  const scale = Math.max(0.4, Math.min(
    0.85,
    Math.max(1, frameWidth - horizontalPadding * 2) / Math.max(1, maxX - minX),
    Math.max(1, frameHeight - topPadding - bottomPadding) / Math.max(1, maxY - minY),
  ));
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return {
    x: frameWidth / 2 - centerX * scale,
    y: (frameHeight + topPadding - bottomPadding) / 2 - centerY * scale,
    scale,
  };
}

export function runtimeWorkbenchLayoutIsPristine(snapshot: RuntimeWorkbenchLayoutSnapshot): boolean {
  return snapshot.revision === 0
    && (snapshot.widgets ?? []).length <= 0
    && (snapshot.sticky_notes ?? []).length <= 0
    && (snapshot.annotations ?? []).length <= 0
    && (snapshot.background_layers ?? []).length <= 0;
}

export function runtimeWorkbenchLayoutWidgetsEqual(
  left: readonly RuntimeWorkbenchLayoutWidget[] | null | undefined,
  right: readonly RuntimeWorkbenchLayoutWidget[] | null | undefined,
): boolean {
  const leftWidgets = left ?? [];
  const rightWidgets = right ?? [];
  if (leftWidgets.length !== rightWidgets.length) {
    return false;
  }
  return leftWidgets.every((widget, index) => {
    const other = rightWidgets[index];
    return widget.widget_id === other.widget_id
      && widget.widget_type === other.widget_type
      && widget.x === other.x
      && widget.y === other.y
      && widget.width === other.width
      && widget.height === other.height
      && widget.z_index === other.z_index
      && widget.created_at_unix_ms === other.created_at_unix_ms;
  });
}

export function runtimeWorkbenchWidgetStateDataEqual(
  left: RuntimeWorkbenchWidgetStateData,
  right: RuntimeWorkbenchWidgetStateData,
): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === 'git_diff' && right.kind === 'git_diff') {
    return left.diff.repoRootPath === right.diff.repoRootPath
      && left.diff.workspaceSection === right.diff.workspaceSection
      && left.diff.path === right.diff.path && left.diff.oldPath === right.diff.oldPath
      && left.diff.newPath === right.diff.newPath && left.diff.changeType === right.diff.changeType;
  }
  if (left.kind === 'files' && right.kind === 'files') {
    return left.current_path === right.current_path && (left.root_id ?? '') === (right.root_id ?? '');
  }
  if (left.kind === 'terminal' && right.kind === 'terminal') {
    return left.session_ids.length === right.session_ids.length
      && left.session_ids.every((id, index) => right.session_ids[index] === id)
      && left.font_size === right.font_size
      && left.font_family_id === right.font_family_id;
  }
  if (left.kind === 'preview' && right.kind === 'preview') {
    const leftItem = left.item;
    const rightItem = right.item;
    if (!leftItem || !rightItem) return leftItem === rightItem;
    return leftItem.id === rightItem.id
      && leftItem.type === rightItem.type
      && leftItem.path === rightItem.path
      && leftItem.name === rightItem.name
      && leftItem.size === rightItem.size;
  }
  if (left.kind === 'plugin' && right.kind === 'plugin') {
    return left.plugin_instance_id === right.plugin_instance_id
      && left.plugin_id === right.plugin_id
      && left.surface_id === right.surface_id
      && left.display_name === right.display_name
      && left.expected_management_revision === right.expected_management_revision;
  }
  return false;
}

export function runtimeWorkbenchWidgetStatesEqual(
  left: readonly RuntimeWorkbenchWidgetState[],
  right: readonly RuntimeWorkbenchWidgetState[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((state, index) => {
    const other = right[index];
    return state.widget_id === other.widget_id
      && state.widget_type === other.widget_type
      && state.revision === other.revision
      && runtimeWorkbenchWidgetStateDataEqual(state.state, other.state);
  });
}

export function runtimeWorkbenchWidgetStateById(
  states: readonly RuntimeWorkbenchWidgetState[],
): Record<string, RuntimeWorkbenchWidgetState> {
  return Object.fromEntries(states.map((state) => [state.widget_id, state]));
}

export function runtimeWorkbenchStickyNotesEqual(
  left: readonly WorkbenchStickyNoteItem[] | null | undefined,
  right: readonly WorkbenchStickyNoteItem[] | null | undefined,
): boolean {
  const leftNotes = left ?? [];
  const rightNotes = right ?? [];
  if (leftNotes.length !== rightNotes.length) {
    return false;
  }
  return leftNotes.every((note, index) => {
    const other = rightNotes[index];
    return note.id === other.id
      && note.kind === other.kind
      && (note.title ?? '') === (other.title ?? '')
      && note.body === other.body
      && note.color === other.color
      && (note.material ?? 'tint') === (other.material ?? 'tint')
      && note.x === other.x
      && note.y === other.y
      && note.width === other.width
      && note.height === other.height
      && note.z_index === other.z_index
      && note.created_at_unix_ms === other.created_at_unix_ms
      && note.updated_at_unix_ms === other.updated_at_unix_ms;
  });
}

export function runtimeWorkbenchAnnotationsEqual(
  left: readonly WorkbenchAnnotationItem[] | null | undefined,
  right: readonly WorkbenchAnnotationItem[] | null | undefined,
): boolean {
  const leftAnnotations = left ?? [];
  const rightAnnotations = right ?? [];
  if (leftAnnotations.length !== rightAnnotations.length) {
    return false;
  }
  return leftAnnotations.every((annotation, index) => {
    const other = rightAnnotations[index];
    return annotation.id === other.id
      && annotation.kind === other.kind
      && annotation.text === other.text
      && annotation.font_family === other.font_family
      && annotation.font_size === other.font_size
      && annotation.font_weight === other.font_weight
      && annotation.color === other.color
      && annotation.align === other.align
      && annotation.x === other.x
      && annotation.y === other.y
      && annotation.width === other.width
      && annotation.height === other.height
      && annotation.z_index === other.z_index
      && annotation.created_at_unix_ms === other.created_at_unix_ms
      && annotation.updated_at_unix_ms === other.updated_at_unix_ms;
  });
}

export function runtimeWorkbenchBackgroundLayersEqual(
  left: readonly WorkbenchBackgroundLayer[] | null | undefined,
  right: readonly WorkbenchBackgroundLayer[] | null | undefined,
): boolean {
  const leftLayers = left ?? [];
  const rightLayers = right ?? [];
  if (leftLayers.length !== rightLayers.length) {
    return false;
  }
  return leftLayers.every((layer, index) => {
    const other = rightLayers[index];
    return layer.id === other.id
      && layer.name === other.name
      && layer.fill === other.fill
      && layer.opacity === other.opacity
      && layer.material === other.material
      && layer.x === other.x
      && layer.y === other.y
      && layer.width === other.width
      && layer.height === other.height
      && layer.z_index === other.z_index
      && layer.created_at_unix_ms === other.created_at_unix_ms
      && layer.updated_at_unix_ms === other.updated_at_unix_ms;
  });
}

export function runtimeWorkbenchSharedLayoutEqual(
  left: Partial<Pick<RuntimeWorkbenchLayoutSnapshot, 'widgets' | 'sticky_notes' | 'annotations' | 'background_layers'>>,
  right: Partial<Pick<RuntimeWorkbenchLayoutSnapshot, 'widgets' | 'sticky_notes' | 'annotations' | 'background_layers'>>,
): boolean {
  return runtimeWorkbenchLayoutWidgetsEqual(left.widgets, right.widgets)
    && runtimeWorkbenchStickyNotesEqual(left.sticky_notes, right.sticky_notes)
    && runtimeWorkbenchAnnotationsEqual(left.annotations, right.annotations)
    && runtimeWorkbenchBackgroundLayersEqual(left.background_layers, right.background_layers);
}

function selectedObjectExists(
  selectedObject: WorkbenchSelection | null | undefined,
  state: Pick<WorkbenchState, 'widgets' | 'stickyNotes' | 'annotations' | 'backgroundLayers'>,
): boolean {
  const id = compact(selectedObject?.id);
  if (!selectedObject || !id) {
    return false;
  }
  if (selectedObject.kind === 'widget') {
    return state.widgets.some((widget) => widget.id === id);
  }
  if (selectedObject.kind === 'sticky_note') {
    return (state.stickyNotes ?? []).some((note) => note.id === id);
  }
  if (selectedObject.kind === 'annotation') {
    return (state.annotations ?? []).some((annotation) => annotation.id === id);
  }
  if (selectedObject.kind === 'background_layer') {
    return (state.backgroundLayers ?? []).some((layer) => layer.id === id);
  }
  return false;
}

export function extractRuntimeWorkbenchLayoutFromSurfaceState(
  state: WorkbenchState,
): Readonly<{
  widgets: RuntimeWorkbenchLayoutWidget[];
  sticky_notes: WorkbenchStickyNoteItem[];
  annotations: WorkbenchAnnotationItem[];
  background_layers: WorkbenchBackgroundLayer[];
}> {
  const widgets = (state.widgets ?? [])
    .map((widget) => normalizeRuntimeWorkbenchLayoutWidget({
      widget_id: widget.id,
      widget_type: widget.type,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      z_index: widget.z_index,
      created_at_unix_ms: widget.created_at_unix_ms,
    }))
    .filter((widget): widget is RuntimeWorkbenchLayoutWidget => widget !== null)
    .sort((left, right) => {
      if (left.z_index !== right.z_index) {
        return left.z_index - right.z_index;
      }
      if (left.created_at_unix_ms !== right.created_at_unix_ms) {
        return left.created_at_unix_ms - right.created_at_unix_ms;
      }
      return left.widget_id.localeCompare(right.widget_id);
    });
  const stickyNotes = sortLayerItems((state.stickyNotes ?? [])
    .map((note) => normalizeWorkbenchStickyNote(note))
    .filter((note): note is WorkbenchStickyNoteItem => note !== null));
  const annotations = sortLayerItems((state.annotations ?? [])
    .map((annotation) => normalizeWorkbenchAnnotation(annotation))
    .filter((annotation): annotation is WorkbenchAnnotationItem => annotation !== null));
  const backgroundLayers = sortLayerItems((state.backgroundLayers ?? [])
    .map((layer) => normalizeWorkbenchBackgroundLayer(layer))
    .filter((layer): layer is WorkbenchBackgroundLayer => layer !== null));
  return {
    widgets,
    sticky_notes: stickyNotes,
    annotations,
    background_layers: backgroundLayers,
  };
}

export function projectWorkbenchStateFromRuntimeLayout(args: Readonly<{
  snapshot: RuntimeWorkbenchLayoutSnapshot;
  localState: PersistedWorkbenchLocalState;
  existingState?: WorkbenchState | null;
  widgetDefinitions: readonly WorkbenchWidgetDefinition[];
}>): WorkbenchState {
  const defaultState = createDefaultWorkbenchState(args.widgetDefinitions);
  const widgetDefinitionByType = new Map(args.widgetDefinitions.map((definition) => [definition.type, definition]));
  const existingWidgetByID = new Map((args.existingState?.widgets ?? []).map((widget) => [widget.id, widget]));
  const runtimeWidgetByID = new Map(args.snapshot.widgets.map((widget) => [widget.widget_id, widget]));
  const visitedWidgetIDs = new Set<string>();

  const projectRuntimeWidget = (widget: RuntimeWorkbenchLayoutWidget): WorkbenchState['widgets'][number] | null => {
    const definition = widgetDefinitionByType.get(widget.widget_type);
    if (!definition) {
      return null;
    }
    const existing = existingWidgetByID.get(widget.widget_id);
    const title = existing?.type === widget.widget_type
      ? compact(existing.title) || definition.defaultTitle
      : definition.defaultTitle;
    return {
      id: widget.widget_id,
      type: widget.widget_type,
      title,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      z_index: widget.z_index,
      created_at_unix_ms: widget.created_at_unix_ms,
    };
  };

  const widgets: WorkbenchState['widgets'] = [];
  for (const existing of args.existingState?.widgets ?? []) {
    const runtimeWidget = runtimeWidgetByID.get(existing.id);
    if (!runtimeWidget || visitedWidgetIDs.has(runtimeWidget.widget_id)) {
      continue;
    }
    const projectedWidget = projectRuntimeWidget(runtimeWidget);
    if (!projectedWidget) {
      continue;
    }
    visitedWidgetIDs.add(runtimeWidget.widget_id);
    widgets.push(projectedWidget);
  }

  for (const runtimeWidget of args.snapshot.widgets) {
    if (visitedWidgetIDs.has(runtimeWidget.widget_id)) {
      continue;
    }
    const projectedWidget = projectRuntimeWidget(runtimeWidget);
    if (!projectedWidget) {
      continue;
    }
    visitedWidgetIDs.add(runtimeWidget.widget_id);
    widgets.push(projectedWidget);
  }

  const widgetIDs = new Set(widgets.map((widget) => widget.id));
  const liveSelectedWidgetId = compact(args.existingState?.selectedWidgetId);
  const selectedWidgetId = widgetIDs.has(liveSelectedWidgetId)
    ? liveSelectedWidgetId
    : null;
  const stickyNotes = projectLayerItemsInStableOrder(
    args.snapshot.sticky_notes,
    args.existingState?.stickyNotes,
  );
  const annotations = projectLayerItemsInStableOrder(
    args.snapshot.annotations,
    args.existingState?.annotations,
  );
  const backgroundLayers = projectLayerItemsInStableOrder(
    args.snapshot.background_layers,
    args.existingState?.backgroundLayers,
  );
  const selectedObject = selectedObjectExists(args.existingState?.selectedObject, {
    widgets,
    stickyNotes,
    annotations,
    backgroundLayers,
  }) ? args.existingState?.selectedObject ?? null : null;
  const sanitized = sanitizeWorkbenchState(
    {
      ...defaultState,
      widgets,
      viewport: args.existingState?.viewport ?? defaultState.viewport,
      locked: args.localState.locked,
      filters: defaultState.filters,
      selectedWidgetId,
      theme: args.localState.theme,
      mode: args.localState.mode,
      activeTool: args.localState.activeTool,
      selectedObject,
      stickyNotes,
      annotations,
      backgroundLayers,
    },
    {
      widgetDefinitions: args.widgetDefinitions,
      createFallbackState: () => createDefaultWorkbenchState(args.widgetDefinitions),
    },
  );
  return {
    ...sanitized,
    mode: args.localState.mode,
    activeTool: args.localState.activeTool,
    selectedObject,
    stickyNotes,
    annotations,
    backgroundLayers,
  };
}
