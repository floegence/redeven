import './terminal-mobile-navigation.css';
import './terminal-workspace.css';
import { Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ResizeHandle, Sidebar, SidebarContent, SidebarItemList, SidebarSection } from '@floegence/floe-webapp-core/layout';
import { Button, Input, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Link, MoreHorizontal, Plus, Refresh, Search, Terminal, Wand, X } from '@floegence/floe-webapp-core/icons';

import { FolderIcon, FolderOpenIcon } from '@floegence/floe-webapp-core/file-browser';

import { useI18n } from '../i18n';
import { Tooltip } from '../primitives/Tooltip';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';
import {
  TERMINAL_AGENT_CLI_PRESENTATIONS,
  type TerminalSessionOutputState,
} from './terminalAgentSessionPresentation';
import type { TerminalAgentCliIdentity } from '@floegence/floeterm-terminal-web/sessions';
import type { TerminalSessionChromeAvatar } from '../services/terminalSessionChrome';
import { TerminalAgentGlyph } from './TerminalAgentGlyph';
import { TerminalSidebarRows } from './TerminalSidebarRows';

export type TerminalSessionTransitionIndicator = 'none' | 'spinner' | 'failed';
export type TerminalSessionAttentionState = 'none' | 'waiting' | 'unread';
export type TerminalSessionTransitionState = 'none' | 'creating' | 'reconnecting' | 'opening' | 'failed';
export type TerminalSessionFailureKind = 'none' | 'creation' | 'runtime';
export type TerminalFilesAvailability = 'available' | 'remote' | 'verifying' | 'invalid' | 'permission';

export type TerminalSessionNavigationItem = Readonly<{
  conversationPhase?: 'unknown' | 'idle' | 'working' | 'waiting_user';
  id: string;
  rowKey?: string;
  label: string;
  title: string;
  avatarInitial: string;
  avatarTone: Readonly<{
    background: string;
    border: string;
    foreground: string;
  }>;
  avatar: TerminalSessionChromeAvatar;
  subtitleIcon: 'none' | 'link';
  subtitle: string;
  fullPath: string;
  localWorkingDir: string;
  transitionIndicator: TerminalSessionTransitionIndicator;
  processRunning: boolean;
  transitionState: TerminalSessionTransitionState;
  failureKind: TerminalSessionFailureKind;
  outputState: TerminalSessionOutputState;
  activitySource: 'none' | 'semantic' | 'output';
  attentionState: TerminalSessionAttentionState;
  remote: boolean;
  canBrowsePath: boolean;
  filesAvailability: TerminalFilesAvailability;
  canClear: boolean;
  canDuplicate: boolean;
  closable: boolean;
}>;

export type TerminalSessionNavigationGroup = Readonly<{
  claudeNaming?: boolean;
  qualifier?: string;
  launcher?: Exclude<import('../protocol/redeven_v1/sdk/terminal').TerminalGroupLauncher, ''>;
  id: string;
  name: string;
  defaultWorkingDir: string;
  isDefault: boolean;
  pending?: boolean;
  expanded: boolean;
  itemIds: readonly string[];
  totalSessionCount: number;
}>;

export type TerminalSessionNavigatorProps = Readonly<{
  accessibilityIdPrefix: string;
  mobile: boolean;
  width?: number;
  resizable?: boolean;
  onResize?: (delta: number) => void;
  onResizeEnd?: () => void;
  drawerOpen: boolean;
  drawerModalCovered?: boolean;
  connected: boolean;
  refreshing: boolean;
  activeTitle: string;
  activeAvatar: TerminalSessionChromeAvatar;
  filterQuery: string;
  itemIds: readonly string[];
  itemById: ReadonlyMap<string, TerminalSessionNavigationItem>;
  groups?: readonly TerminalSessionNavigationGroup[];
  sidebarActiveSessionId: string | null;
  activeSessionId: string | null;
  copiedPathSessionId: string | null;
  emptyListLoading: boolean;
  ownedLayerIds?: readonly string[];
  isFocusWithinOwnedLayer?: (target: Node | null) => boolean;
  /** Owning terminal panel; keeps session previews visible over workspace drop targets. */
  dragPreviewBoundary?: () => HTMLElement | undefined;
  footerActions?: JSX.Element;
  viewList?: JSX.Element;
  onCloseDrawer: () => void;
  onDrawerPresenceChange?: (present: boolean) => void;
  onCreateSessionInGroup?: (groupId: string) => void;
  onEditTitleSettings?: (groupId: string) => void;
  onCreateGroup?: () => void;
  onToggleGroup?: (groupId: string) => void;
  onRelocateSession?: (sessionId: string, groupId: string, beforeSessionId: string | null) => void;
  onReorderGroup?: (groupId: string, beforeGroupId: string | null) => void;
  onOpenGroupContextMenu?: (event: MouseEvent, groupId: string) => void;
  onOpenTreeContextMenu?: (event: MouseEvent) => void;
  onRefresh: () => void;
  onFilterQueryChange: (value: string) => void;
  onPreviewSession: (event: PointerEvent, sessionId: string) => void;
  onResetSessionPreview: () => void;
  onSelectSession: (sessionId: string) => void;
  onOpenKeyboardMenu: (event: KeyboardEvent, item: TerminalSessionNavigationItem) => void;
  onOpenContextMenu: (event: MouseEvent, item: TerminalSessionNavigationItem) => void;
  onCopyPath: (item: TerminalSessionNavigationItem) => void;
  onCloseSession: (sessionId: string) => void;
  onOpenFiles: (item: TerminalSessionNavigationItem) => void;
}>;

export function TerminalSessionTransitionBadge(props: { state: TerminalSessionTransitionIndicator }) {
  return (
    <>
      <Show when={props.state === 'spinner'}>
        <span
          class="absolute -bottom-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full border-2 border-sidebar bg-sidebar text-sidebar-foreground shadow-sm"
          data-terminal-transition-indicator="spinner"
          data-terminal-tab-status="spinner"
          aria-hidden="true"
        >
          <svg class="h-2.5 w-2.5 animate-spin motion-reduce:animate-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="8" class="opacity-20" stroke="currentColor" stroke-width="3" />
            <path d="M20 12a8 8 0 0 0-8-8" class="opacity-100" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
          </svg>
        </span>
      </Show>
      <Show when={props.state === 'failed'}>
        <span class="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-sidebar bg-error shadow-sm" data-terminal-transition-indicator="failed" data-terminal-tab-status="failed" aria-hidden="true" />
      </Show>
      <Show when={props.state === 'none'}>
        <span class="hidden" data-terminal-transition-indicator="none" aria-hidden="true" />
      </Show>
    </>
  );
}

function TerminalAgentIdentity(props: {
  identity: TerminalAgentCliIdentity;
  sessionId: string;
  transitionIndicator: TerminalSessionTransitionIndicator;
}) {
  return (
    <span
      class="pointer-events-none relative z-10 inline-flex size-4 shrink-0 items-center justify-center"
      data-terminal-session-avatar={props.sessionId}
      data-terminal-agent-identity={props.identity}
      aria-hidden="true"
    >
      <TerminalAgentGlyph identity={props.identity} />
      <TerminalSessionTransitionBadge state={props.transitionIndicator} />
    </span>
  );
}

export function TerminalSessionChromeIcon(props: {
  avatar: TerminalSessionChromeAvatar;
  class?: string;
}) {
  const iconClass = () => props.class ?? 'h-3.5 w-3.5';

  return (
    <Show
      when={props.avatar.kind === 'agent' && props.avatar.identity}
      fallback={props.avatar.kind === 'link'
        ? <Link class={iconClass()} />
        : <Terminal class={iconClass()} />}
    >
      {identity => <TerminalAgentGlyph identity={identity()} class={iconClass()} />}
    </Show>
  );
}

export function TerminalOutputStatusGlyph(props: {
  state: Exclude<TerminalSessionOutputState, 'none'>;
}) {
  return (
    <svg class="h-4 w-4" viewBox="0 0 16 16" fill="currentColor" data-terminal-output-state={props.state} aria-hidden="true">
      <rect class="redeven-terminal-output-wave-bar" x="2" y="5" width="2" height="6" rx="1" />
      <rect class="redeven-terminal-output-wave-bar" x="7" y="2.5" width="2" height="11" rx="1" />
      <rect class="redeven-terminal-output-wave-bar" x="12" y="4" width="2" height="8" rx="1" />
    </svg>
  );
}

export function terminalStatusSentence(
  value: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const normalized = value.trim();
  if (!normalized || /[.!?…。！？]$/u.test(normalized)) return normalized;
  return t('terminal.statusSentence', { status: normalized });
}

export function joinTerminalStatusAnnouncements(
  values: readonly string[],
  t: ReturnType<typeof useI18n>['t'],
): string {
  return values.reduce((combined, current) => (
    combined
      ? t('terminal.statusAnnouncementPair', { first: combined, second: current })
      : current
  ), '');
}

function terminalActivityTooltip(
  source: 'semantic' | 'output',
  unread: boolean,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const activity = source === 'semantic'
    ? t('terminalAgentActivity.working')
    : t('terminal.outputStreaming');
  return unread
    ? t('terminal.activityWithUnreadOutput', {
      activity,
      unread: t('terminal.unreadOutputDescription'),
    })
    : activity;
}

export function describeTerminalSessionNavigationItem(
  item: TerminalSessionNavigationItem,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const agentPresentation = item.avatar.kind === 'agent'
    ? TERMINAL_AGENT_CLI_PRESENTATIONS[item.avatar.identity]
    : null;
  const descriptions = [
    agentPresentation ? t('terminal.agentCliDescription', { name: agentPresentation.label }) : '',
    item.transitionState === 'creating' ? t('terminal.creatingStatus') : '',
    item.transitionState === 'reconnecting' ? t('terminal.reconnecting') : '',
    item.transitionState === 'opening' ? t('terminal.remoteOpeningStatus') : '',
    item.failureKind === 'creation' ? t('terminal.creationFailedStatus') : '',
    item.failureKind === 'runtime' ? t('terminal.terminalUnavailable') : '',
    item.processRunning && item.transitionState === 'none' ? t('terminal.processRunningDescription') : '',
    item.outputState !== 'none' && item.activitySource === 'semantic' ? t('terminalAgentActivity.working') : '',
    item.outputState !== 'none' && item.activitySource === 'output' ? t('terminal.outputStreaming') : '',
    item.attentionState === 'waiting' ? t('terminalAgentActivity.userInputRequired') : '',
    item.attentionState === 'unread' ? t('terminal.unreadOutputDescription') : '',
  ].filter(Boolean).map((description) => terminalStatusSentence(description, t));
  return joinTerminalStatusAnnouncements(descriptions, t);
}

function installTransparentNativeDragImage(event: DragEvent) {
  if (typeof document === 'undefined'
    || !event.dataTransfer
    || typeof event.dataTransfer.setDragImage !== 'function') return;
  const transparentImage = document.createElement('span');
  transparentImage.className = 'pointer-events-none fixed left-0 top-0 h-px w-px opacity-0';
  transparentImage.dataset.terminalNativeDragImage = 'true';
  transparentImage.setAttribute('aria-hidden', 'true');
  document.body.append(transparentImage);
  event.dataTransfer.setDragImage(transparentImage, 0, 0);
  requestAnimationFrame(() => transparentImage.remove());
}

function sanitizeDragPreviewClone(clone: HTMLElement) {
  for (const element of [clone, ...clone.querySelectorAll<HTMLElement>('*')]) {
    for (const attribute of [...element.attributes]) {
      if (attribute.name === 'id'
        || attribute.name === 'title'
        || attribute.name === 'draggable'
        || attribute.name === 'tabindex'
        || attribute.name === 'aria-describedby'
        || attribute.name === 'aria-current'
        || attribute.name === 'aria-grabbed'
        || attribute.name === 'aria-haspopup'
        || attribute.name.startsWith('data-terminal-')
        || attribute.name === 'data-testid') {
        element.removeAttribute(attribute.name);
      }
    }
    element.tabIndex = -1;
    element.style.pointerEvents = 'none';
  }
}

function TerminalGroupSessions(props: { expanded: boolean; id: string; children: JSX.Element }) {
  let region: HTMLDivElement | undefined;
  const presence = createFloatingPresence({ open: () => props.expanded, element: () => region });
  return (
    <div ref={region} class="terminal-group-disclosure" inert={!props.expanded}>
      <Show when={presence.mounted()}>
        <div class="min-h-0 overflow-y-clip">
          <div class="relative pt-0.5" data-terminal-group-sessions={props.id} data-terminal-tree-children={props.id}>
            {props.children}
          </div>
        </div>
      </Show>
    </div>
  );
}

export function TerminalSessionNavigator(props: TerminalSessionNavigatorProps) {
  const i18n = useI18n();
  const sidebarWidth = () => (props.mobile ? 232 : props.width ?? 258);
  let drawerDialogEl: HTMLDivElement | undefined;
  let dragBoundaryEl: HTMLDivElement | undefined;
  let dragPreviewEl: HTMLDivElement | undefined;
  let dragPreviewBoundaryEl: HTMLElement | undefined;
  let dragPreviewReturnTimer: number | undefined;
  let dragPreviewReturning = false;
  let dragPreviewMetrics: Readonly<{
    width: number;
    height: number;
    pointerOffsetX: number;
    pointerOffsetY: number;
    source: HTMLElement;
  }> | null = null;
  const navigationGroups = createMemo<readonly TerminalSessionNavigationGroup[]>(() => props.groups ?? [{
    id: 'default',
    name: 'Default',
    defaultWorkingDir: '',
    isDefault: true,
    expanded: true,
    itemIds: props.itemIds,
    totalSessionCount: props.itemIds.length,
  }]);
  const [draggedSessionId, setDraggedSessionId] = createSignal<string | null>(null);
  const [draggedGroupId, setDraggedGroupId] = createSignal<string | null>(null);
  const [dropIntent, setDropIntent] = createSignal<Readonly<{
    groupId: string;
    beforeSessionId: string | null;
    targetSessionId: string | null;
    position: 'group' | 'before' | 'after';
  }> | null>(null);
  const [groupDropIntent, setGroupDropIntent] = createSignal<Readonly<{
    beforeGroupId: string | null;
    targetGroupId: string | null;
    position: 'before' | 'after';
  }> | null>(null);
  const clearDragPreview = () => {
    if (dragPreviewReturnTimer !== undefined) window.clearTimeout(dragPreviewReturnTimer);
    dragPreviewEl?.remove();
    dragPreviewEl = undefined;
    dragPreviewBoundaryEl = undefined;
    dragPreviewReturnTimer = undefined;
    dragPreviewReturning = false;
    dragPreviewMetrics = null;
  };
  const clearDragSignals = () => {
    setDraggedSessionId(null);
    setDraggedGroupId(null);
    setDropIntent(null);
    setGroupDropIntent(null);
  };
  const resolveDragBoundaryGeometry = () => {
    const boundary = dragPreviewBoundaryEl ?? dragBoundaryEl;
    if (!boundary) return null;
    const rect = boundary.getBoundingClientRect();
    const width = boundary.offsetWidth || rect.width;
    const height = boundary.offsetHeight || rect.height;
    const scaleX = width > 0 && rect.width > 0 ? rect.width / width : 1;
    const scaleY = height > 0 && rect.height > 0 ? rect.height / height : 1;
    return {
      rect,
      width,
      height,
      scaleX: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
      scaleY: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
    };
  };
  const updateDragPreviewPosition = (clientX: number, clientY: number) => {
    const geometry = resolveDragBoundaryGeometry();
    if (!geometry || !dragPreviewEl || !dragPreviewMetrics) return;
    const maxLeft = Math.max(0, geometry.width - dragPreviewMetrics.width);
    const maxTop = Math.max(0, geometry.height - dragPreviewMetrics.height);
    const localPointerX = (clientX - geometry.rect.left) / geometry.scaleX;
    const localPointerY = (clientY - geometry.rect.top) / geometry.scaleY;
    const left = Math.min(maxLeft, Math.max(0, localPointerX - dragPreviewMetrics.pointerOffsetX));
    const top = Math.min(maxTop, Math.max(0, localPointerY - dragPreviewMetrics.pointerOffsetY));
    dragPreviewEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };
  const beginDragPreview = (event: DragEvent, kind: 'session' | 'group', source: HTMLElement) => {
    clearDragPreview();
    dragPreviewBoundaryEl = kind === 'session' ? props.dragPreviewBoundary?.() ?? dragBoundaryEl : dragBoundaryEl;
    const geometry = resolveDragBoundaryGeometry();
    if (!dragPreviewBoundaryEl || !geometry || !event.dataTransfer) return;
    installTransparentNativeDragImage(event);
    const sourceRect = source.getBoundingClientRect();
    const sourceWidth = source.offsetWidth || sourceRect.width / geometry.scaleX;
    const sourceHeight = source.offsetHeight || sourceRect.height / geometry.scaleY;
    const width = Math.min(sourceWidth, geometry.width);
    const height = Math.min(sourceHeight, geometry.height);
    const preview = document.createElement('div');
    preview.className = `pointer-events-none absolute left-0 top-0 z-[60] overflow-hidden bg-sidebar/95 opacity-95 shadow-[0_10px_28px_color-mix(in_srgb,var(--foreground)_18%,transparent)] will-change-transform ${kind === 'group' ? 'rounded-lg' : 'rounded-md'}`;
    preview.dataset.terminalDragPreview = kind;
    preview.dataset.terminalDragPreviewSource = source.dataset.terminalSessionRow
      ?? source.dataset.terminalGroupHeader
      ?? '';
    preview.setAttribute('aria-hidden', 'true');
    preview.setAttribute('inert', '');
    preview.style.width = `${width}px`;
    preview.style.height = `${height}px`;
    const clone = source.cloneNode(true) as HTMLElement;
    sanitizeDragPreviewClone(clone);
    clone.style.width = '100%';
    clone.style.height = '100%';
    clone.style.margin = '0';
    clone.style.opacity = '1';
    clone.style.transform = 'none';
    preview.append(clone);
    dragPreviewBoundaryEl.append(preview);
    dragPreviewEl = preview;
    dragPreviewMetrics = {
      width,
      height,
      pointerOffsetX: Math.min(width, Math.max(0, (event.clientX - sourceRect.left) / geometry.scaleX)),
      pointerOffsetY: Math.min(height, Math.max(0, (event.clientY - sourceRect.top) / geometry.scaleY)),
      source,
    };
    updateDragPreviewPosition(event.clientX, event.clientY);
  };
  const clearDragState = () => {
    clearDragPreview();
    clearDragSignals();
  };
  const returnDragPreview = () => {
    if (dragPreviewReturning) return;
    const preview = dragPreviewEl;
    const metrics = dragPreviewMetrics;
    clearDragSignals();
    const geometry = resolveDragBoundaryGeometry();
    if (!preview || !metrics || !geometry) {
      clearDragPreview();
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      clearDragPreview();
      return;
    }
    const sourceRect = metrics.source.getBoundingClientRect();
    const maxLeft = Math.max(0, geometry.width - metrics.width);
    const maxTop = Math.max(0, geometry.height - metrics.height);
    const sourceLeft = Math.min(maxLeft, Math.max(0, (sourceRect.left - geometry.rect.left) / geometry.scaleX));
    const sourceTop = Math.min(maxTop, Math.max(0, (sourceRect.top - geometry.rect.top) / geometry.scaleY));
    const targetTransform = `translate3d(${Math.round(sourceLeft)}px, ${Math.round(sourceTop)}px, 0)`;
    if (preview.style.transform === targetTransform) {
      clearDragPreview();
      return;
    }
    dragPreviewReturning = true;
    preview.dataset.terminalDragPreviewReturning = 'true';
    preview.style.transitionProperty = 'transform, opacity';
    preview.style.transitionDuration = '160ms';
    preview.style.transitionTimingFunction = 'cubic-bezier(0.22, 1, 0.36, 1)';
    void preview.offsetWidth;
    const finishReturn = () => {
      if (dragPreviewEl !== preview) return;
      clearDragPreview();
    };
    preview.addEventListener('transitionend', finishReturn, { once: true });
    preview.style.transform = targetTransform;
    preview.style.opacity = '0';
    dragPreviewReturnTimer = window.setTimeout(finishReturn, 220);
  };
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const returnNativeDragState = () => returnDragPreview();
    const updateNativeDragPreview = (event: DragEvent) => {
      updateDragPreviewPosition(event.clientX, event.clientY);
      if (draggedSessionId() === null && draggedGroupId() === null) return;
      // Treat the whole document as an accepted surface for this internal drag.
      // Otherwise Chromium runs its native invalid-drop snapback before dragend,
      // delaying Redeven's own constrained return animation.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      const target = event.target;
      if (!(target instanceof Node) || !dragBoundaryEl?.contains(target)) {
        setDropIntent(null);
        setGroupDropIntent(null);
      }
    };
    const completeNativeDrop = (event: DragEvent) => {
      if (!dragPreviewEl) return;
      event.preventDefault();
      returnDragPreview();
    };
    document.addEventListener('dragover', updateNativeDragPreview, true);
    document.addEventListener('dragend', returnNativeDragState);
    document.addEventListener('drop', completeNativeDrop);
    window.addEventListener('blur', clearDragState);
    onCleanup(() => {
      document.removeEventListener('dragover', updateNativeDragPreview, true);
      document.removeEventListener('dragend', returnNativeDragState);
      document.removeEventListener('drop', completeNativeDrop);
      window.removeEventListener('blur', clearDragState);
      clearDragPreview();
    });
  }
  const draggedSessionTitle = createMemo(() => {
    const sessionId = draggedSessionId();
    return sessionId ? props.itemById.get(sessionId)?.title ?? '' : '';
  });
  const dropAnnouncement = createMemo(() => {
    const intent = dropIntent();
    if (!intent) return i18n.t('terminal.draggingSession', { session: draggedSessionTitle() });
    const group = navigationGroups().find((candidate) => candidate.id === intent.groupId);
    if (intent.position === 'group') {
      return i18n.t('terminal.moveToGroupNamed', { group: group?.name ?? '' });
    }
    const target = intent.targetSessionId ? props.itemById.get(intent.targetSessionId) : null;
    return i18n.t(
      intent.position === 'before' ? 'terminal.placeBeforeSession' : 'terminal.placeAfterSession',
      { session: target?.title ?? '' },
    );
  });
  const draggedSessionFromEvent = (event: DragEvent): string => (
    draggedSessionId()
    || event.dataTransfer?.getData('application/x-redeven-terminal-session').trim()
    || ''
  );
  const acceptsTerminalSessionDrag = (event: DragEvent): boolean => Boolean(
    draggedSessionId()
    || event.dataTransfer?.types.includes('application/x-redeven-terminal-session'),
  );
  const draggedGroupFromEvent = (event: DragEvent): string => (
    draggedGroupId()
    || event.dataTransfer?.getData('application/x-redeven-terminal-group').trim()
    || ''
  );
  const acceptsTerminalGroupDrag = (event: DragEvent): boolean => Boolean(
    draggedGroupId()
    || event.dataTransfer?.types.includes('application/x-redeven-terminal-group'),
  );
  const updateGroupOrderDropIntent = (
    event: DragEvent,
    targetGroup: TerminalSessionNavigationGroup,
    requestedPosition: 'before' | 'after',
  ) => {
    const draggedId = draggedGroupFromEvent(event);
    if (!draggedId || draggedId === targetGroup.id) {
      setGroupDropIntent(null);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const orderedTargets = navigationGroups()
      .filter((group) => !group.isDefault && !group.pending && group.id !== draggedId);
    let nextIntent: Readonly<{
      beforeGroupId: string | null;
      targetGroupId: string;
      position: 'before' | 'after';
    }>;
    if (targetGroup.isDefault) {
      const firstTarget = orderedTargets[0];
      if (!firstTarget) {
        setGroupDropIntent(null);
        return;
      }
      nextIntent = {
        beforeGroupId: firstTarget.id,
        targetGroupId: firstTarget.id,
        position: 'before',
      };
    } else {
      const targetIndex = orderedTargets.findIndex((group) => group.id === targetGroup.id);
      if (targetIndex < 0) {
        setGroupDropIntent(null);
        return;
      }
      const nextTarget = orderedTargets[targetIndex + 1];
      nextIntent = requestedPosition === 'before' || !nextTarget
        ? {
            beforeGroupId: requestedPosition === 'before' ? targetGroup.id : null,
            targetGroupId: targetGroup.id,
            position: requestedPosition,
          }
        : {
            beforeGroupId: nextTarget.id,
            targetGroupId: nextTarget.id,
            position: 'before',
          };
    }
    const originalOrder = navigationGroups()
      .filter((group) => !group.isDefault && !group.pending)
      .map((group) => group.id);
    const projected = originalOrder.filter((groupId) => groupId !== draggedId);
    const projectedIndex = nextIntent.beforeGroupId
      ? projected.indexOf(nextIntent.beforeGroupId)
      : -1;
    projected.splice(projectedIndex >= 0 ? projectedIndex : projected.length, 0, draggedId);
    if (projected.every((groupId, index) => groupId === originalOrder[index])) {
      setGroupDropIntent(null);
      return;
    }
    setGroupDropIntent(nextIntent);
  };
  const commitDrop = (event: DragEvent) => {
    const intent = dropIntent();
    const sessionId = draggedSessionFromEvent(event);
    if (!intent || !sessionId) {
      returnDragPreview();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    clearDragState();
    props.onRelocateSession?.(sessionId, intent.groupId, intent.beforeSessionId);
  };
  const commitGroupDrop = (event: DragEvent) => {
    const intent = groupDropIntent();
    const groupId = draggedGroupFromEvent(event);
    if (!intent || !groupId) {
      returnDragPreview();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    clearDragState();
    props.onReorderGroup?.(groupId, intent.beforeGroupId);
  };

  const drawerPresence = createFloatingPresence({ open: () => Boolean(props.mobile && props.drawerOpen), exitDurationMs: 180 });
  createEffect(() => props.onDrawerPresenceChange?.(drawerPresence.mounted()));
  const drawerInitialFocus = () => drawerDialogEl?.querySelector<HTMLElement>(props.mobile
    ? '[data-testid="terminal-session-drawer-close"]'
    : '[data-testid="terminal-session-filter"]');
  const drawerFocusableElements = () => {
    if (!drawerDialogEl) return [];
    return Array.from(drawerDialogEl.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => !element.closest('[inert], [aria-hidden="true"]') && element.tabIndex >= 0);
  };

  createEffect(() => {
    if (!props.mobile || !props.drawerOpen) return;
    queueMicrotask(() => {
      if (!props.mobile || !props.drawerOpen || props.drawerModalCovered || !drawerDialogEl) return;
      const initialFocus = drawerInitialFocus()
        ?? drawerFocusableElements()[0];
      initialFocus?.focus({ preventScroll: true });
    });
  });

  const handleDrawerKeyDown = (event: KeyboardEvent) => {
    if (!props.mobile || !props.drawerOpen) return;
    if (props.isFocusWithinOwnedLayer?.(event.target as Node | null)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onCloseDrawer();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = drawerFocusableElements();
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !drawerDialogEl?.contains(active))) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && (active === last || !drawerDialogEl?.contains(active))) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  let previousItemIds: readonly string[] = props.itemIds;
  let lastFocusedSessionId: string | null = null;
  let focusOwnedByNavigator = false;
  const focusSessionOrFallback = (sessionId: string | null) => {
    const replacement = sessionId
      ? Array.from(drawerDialogEl?.querySelectorAll<HTMLButtonElement>('button[data-terminal-session-id]') ?? [])
          .find((button) => button.dataset.terminalSessionId === sessionId && !button.closest('[inert]'))
      : null;
    const fallback = replacement
      ?? drawerInitialFocus()
      ?? drawerFocusableElements()[0];
    fallback?.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.mobile && props.drawerModalCovered) return;
    const trackFocusOwnership = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (drawerDialogEl?.contains(target)) {
        const row = target instanceof Element
          ? target.closest<HTMLElement>('[data-terminal-session-row]')
          : null;
        if (row?.dataset.terminalSessionRow) {
          lastFocusedSessionId = row.dataset.terminalSessionRow;
        }
        focusOwnedByNavigator = true;
        return;
      }
      if (props.isFocusWithinOwnedLayer?.(target)) {
        focusOwnedByNavigator = true;
        return;
      }
      if (props.mobile && props.drawerOpen) {
        focusOwnedByNavigator = true;
        const fallback = drawerInitialFocus()
          ?? drawerFocusableElements()[0];
        fallback?.focus({ preventScroll: true });
        return;
      }
      focusOwnedByNavigator = false;
    };
    document.addEventListener('keydown', handleDrawerKeyDown);
    document.addEventListener('focusin', trackFocusOwnership);
    onCleanup(() => {
      document.removeEventListener('keydown', handleDrawerKeyDown);
      document.removeEventListener('focusin', trackFocusOwnership);
    });
  });

  createEffect(() => {
    const nextItemIds = props.itemIds;
    const previousIds = previousItemIds;
    previousItemIds = nextItemIds;
    if (!focusOwnedByNavigator || !lastFocusedSessionId) return;
    const previousIndex = previousIds.indexOf(lastFocusedSessionId);
    if (previousIndex < 0 || nextItemIds.includes(lastFocusedSessionId)) return;
    const replacementSessionId = nextItemIds[Math.min(previousIndex, nextItemIds.length - 1)] ?? null;
    lastFocusedSessionId = replacementSessionId;
    queueMicrotask(() => {
      if (!focusOwnedByNavigator) return;
      const active = document.activeElement;
      if (drawerDialogEl?.contains(active) && !active?.closest('[inert]')) {
        const row = active?.closest<HTMLElement>('[data-terminal-session-row]');
        if (row?.dataset.terminalSessionRow) lastFocusedSessionId = row.dataset.terminalSessionRow;
        return;
      }
      if (props.isFocusWithinOwnedLayer?.(active)) return;
      focusSessionOrFallback(replacementSessionId);
    });
  });

  createEffect(() => {
    const focusTopology = props.itemIds.map((sessionId) => {
      const item = props.itemById.get(sessionId);
      return [
        sessionId,
        item?.attentionState,
        item?.outputState,
        item?.closable,
        Boolean(item?.fullPath),
        item?.canBrowsePath,
      ].join(':');
    }).join('|');
    if (!focusTopology || !focusOwnedByNavigator) return;
    queueMicrotask(() => {
      if (!focusOwnedByNavigator) return;
      const active = document.activeElement;
      if (drawerDialogEl?.contains(active) || props.isFocusWithinOwnedLayer?.(active)) return;
      focusSessionOrFallback(lastFocusedSessionId);
    });
  });

  return (
    <>
      <Show when={drawerPresence.mounted()}>
        <div
          class="absolute inset-0 z-30 cursor-pointer bg-[var(--redeven-overlay-scrim)] floe-floating-presence floe-floating-backdrop"
          data-floating-presence={drawerPresence.state()}
          aria-hidden="true"
          data-testid="terminal-session-drawer-backdrop"
          onClick={props.onCloseDrawer}
        />
      </Show>
      <div
        ref={drawerDialogEl}
        class={props.mobile ? (drawerPresence.mounted()
          ? 'terminal-mobile-session-sheet floe-floating-presence floe-bottom-drawer-panel absolute inset-x-2 bottom-2 z-40 overflow-hidden shadow-2xl'
          : 'hidden') : 'contents'}
        data-floating-presence={props.mobile ? drawerPresence.state() : undefined}
        inert={props.mobile && (!props.drawerOpen || props.drawerModalCovered)}
        aria-hidden={props.mobile && (!props.drawerOpen || props.drawerModalCovered) ? 'true' : undefined}
        data-terminal-mobile-drawer={props.mobile ? "true" : undefined}
        data-floe-dialog-surface-host={props.mobile && props.drawerOpen && !props.drawerModalCovered ? 'true' : undefined}
        data-floe-surface-portal-layer={props.mobile && props.drawerOpen && !props.drawerModalCovered ? 'true' : undefined}
        role={props.mobile && props.drawerOpen ? 'dialog' : undefined}
        aria-modal={props.mobile && props.drawerOpen ? 'true' : undefined}
        aria-label={props.mobile && props.drawerOpen ? i18n.t('terminal.sessions') : undefined}
        aria-owns={props.mobile && props.drawerOpen && props.ownedLayerIds?.length
          ? props.ownedLayerIds.join(' ')
          : undefined}
      >
        <Sidebar
          width={sidebarWidth()}
          visibilityMotion="instant"
          resizer={<Show when={!props.mobile && props.resizable}>
            <div
              role="separator" tabIndex={0} aria-orientation="vertical"
              aria-label={i18n.t('terminalWorkspace.resizeSidebar')}
              aria-valuemin={220} aria-valuemax={480} aria-valuenow={Math.round(sidebarWidth())}
              data-terminal-sidebar-resizer
              class="absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize focus-visible:bg-primary focus-visible:outline-none"
              onKeyDown={event => {
                const delta = event.key === 'ArrowLeft' ? -10 : event.key === 'ArrowRight' ? 10 : event.key === 'Home' ? 220 - sidebarWidth() : event.key === 'End' ? 480 - sidebarWidth() : 0;
                if (!delta) return;
                event.preventDefault(); event.stopPropagation();
                props.onResize?.(delta); props.onResizeEnd?.();
              }}
            >
              <span aria-hidden="true"><ResizeHandle direction="horizontal" class="!w-full" onResize={delta => {
                const sidebar = drawerDialogEl?.querySelector<HTMLElement>('.redeven-terminal-session-sidebar');
                const scale = sidebar?.offsetWidth ? sidebar.getBoundingClientRect().width / sidebar.offsetWidth : 1;
                props.onResize?.(delta / (scale || 1));
              }} onResizeEnd={props.onResizeEnd} /></span>
            </div>
          </Show>}
          ariaLabel={i18n.t('terminal.title')}
          class={`redeven-terminal-session-sidebar ${props.mobile
            ? '!h-full !max-h-full !min-h-0 !w-full overflow-hidden'
            : 'overflow-hidden'}`}
        >
          <SidebarContent class="terminal-navigation-content h-full min-h-0 overflow-hidden">
            <div
              ref={dragBoundaryEl}
              class="relative flex h-full min-h-0 select-none flex-col overflow-hidden"
              data-terminal-drag-boundary
              onDragOver={(event) => {
                // Explicit targets stop propagation after setting their intent.
                // Any event reaching the boundary is therefore an invalid slot.
                if (acceptsTerminalSessionDrag(event)) setDropIntent(null);
                if (acceptsTerminalGroupDrag(event)) setGroupDropIntent(null);
              }}
            >
              <Show when={props.mobile}><div class="terminal-mobile-drawer-handle" aria-hidden="true" /></Show>
              <div class="terminal-navigation-heading terminal-session-drawer-header flex shrink-0 items-center gap-2">
              <div class="terminal-navigation-filter relative min-w-0 flex-1">
                <Search class="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  size="sm"
                  value={props.filterQuery}
                  class="w-full select-text pl-7 pr-7"
                  placeholder={i18n.t('terminal.searchSessions')}
                  aria-label={i18n.t('terminal.searchSessions')}
                  data-testid="terminal-session-filter"
                  onInput={(event) => props.onFilterQueryChange(event.currentTarget.value)}
                />
                <Show when={props.filterQuery.length > 0}>
                  <button
                    type="button"
                    class="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
                    aria-label={i18n.t('terminal.clearSessionSearch')}
                    title={i18n.t('terminal.clearSessionSearch')}
                    onClick={() => props.onFilterQueryChange('')}
                  >
                    <X class="h-3.5 w-3.5" />
                  </button>
                </Show>
              </div>
                <Button
                  size="sm"
                  variant="ghost"
                  class="w-7 cursor-pointer p-0 disabled:cursor-not-allowed"
                  data-testid="terminal-sidebar-refresh"
                  onClick={props.onRefresh}
                  disabled={!props.connected || props.refreshing}
                  loading={props.refreshing}
                  title={i18n.t('terminal.refresh')}
                  aria-label={i18n.t('terminal.refresh')}
                >
                  <Refresh class="h-3.5 w-3.5" />
                </Button>
                <Show when={props.mobile}>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="w-7 cursor-pointer p-0"
                    data-testid="terminal-session-drawer-close"
                    onClick={props.onCloseDrawer}
                    title={i18n.t('terminal.closeSessions')}
                    aria-label={i18n.t('terminal.closeSessions')}
                  >
                    <X class="h-3.5 w-3.5" />
                  </Button>
                </Show>
              </div>

            {props.viewList}
            <SidebarSection
              title={i18n.t('terminalWorkspace.groups')}
              actions={(
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-6 w-6 cursor-pointer p-0 disabled:cursor-not-allowed"
                  data-testid="terminal-sidebar-add-group"
                  onClick={() => props.onCreateGroup?.()}
                  disabled={!props.connected}
                  title={i18n.t('terminal.newGroup')}
                  aria-label={i18n.t('terminal.newGroup')}
                >
                  <Plus class="h-3.5 w-3.5" />
                </Button>
              )}
              class="min-h-0 flex flex-1 flex-col overflow-hidden [&>div:last-child]:min-h-0 [&>div:last-child]:flex [&>div:last-child]:flex-1 [&>div:last-child]:flex-col [&>div:last-child]:overflow-hidden"
            >
              <div
                data-testid="terminal-session-list"
                class="min-h-0 flex-1 overflow-hidden"
                onContextMenu={(event) => {
                  const target = event.target instanceof Element ? event.target : null;
                  if (!target || target.closest('[data-terminal-tree-group], button, input, [role="menu"]')) return;
                  props.onOpenTreeContextMenu?.(event);
                }}
              >
                <SidebarItemList
                  {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
                  class="flex min-h-0 h-full flex-col overflow-y-auto overflow-x-hidden pr-0.5 [scrollbar-gutter:stable]"
                >
                  <TerminalSidebarRows ids={navigationGroups().map(group => group.id)}>
                    {groupId => {
                      const navigationGroup = createMemo(() => navigationGroups().find(group => group.id === groupId)!);
                      const itemsByRowKey = createMemo(() => {
                        const items = new Map<string, TerminalSessionNavigationItem>();
                        for (const id of navigationGroup().itemIds) {
                          const item = props.itemById.get(id)!;
                          items.set(item.rowKey ?? id, item);
                        }
                        return items;
                      });
                      return (
                      <div
                        class="group/tree terminal-navigation-group relative transition-opacity duration-150"
                        classList={{
                          'opacity-35': draggedGroupId() === navigationGroup().id,
                        }}
                        data-terminal-group-id={navigationGroup().id}
                        data-terminal-tree-group={navigationGroup().id}
                        data-terminal-group-pending={navigationGroup().pending ? 'true' : 'false'}
                        aria-busy={navigationGroup().pending ? 'true' : undefined}
                        onDragOver={(event) => {
                          if (!acceptsTerminalGroupDrag(event)) return;
                          updateGroupOrderDropIntent(event, navigationGroup(), 'after');
                        }}
                        onDrop={(event) => {
                          if (acceptsTerminalGroupDrag(event)) commitGroupDrop(event);
                        }}
                      >
                        <Show when={groupDropIntent()?.targetGroupId === navigationGroup().id}>
                          <span
                            class={`pointer-events-none absolute left-1 right-1 z-40 flex items-center ${groupDropIntent()?.position === 'before' ? '-top-1.5' : '-bottom-1.5'}`}
                            data-terminal-group-order-drop-hint={navigationGroup().id}
                            data-terminal-group-order-drop-position={groupDropIntent()?.position}
                            aria-hidden="true"
                          >
                            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                            <span class="h-px min-w-2 flex-1 bg-primary" />
                          </span>
                        </Show>
                        <div
                          class={`relative flex ${props.mobile ? 'h-11' : 'h-8'} items-center gap-0.5 rounded-md px-1 text-sidebar-foreground transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--primary)_10%,var(--sidebar))]`}
                          data-terminal-group-header={navigationGroup().id}
                          data-terminal-group-drop-target={dropIntent()?.groupId === navigationGroup().id ? dropIntent()?.position : undefined}
                          data-terminal-group-draggable={!navigationGroup().isDefault && !navigationGroup().pending ? 'true' : 'false'}
                          draggable={!navigationGroup().isDefault && !navigationGroup().pending}
                          aria-grabbed={draggedGroupId() === navigationGroup().id ? 'true' : 'false'}
                          classList={{
                            'opacity-65': navigationGroup().pending,
                            '!bg-[color-mix(in_srgb,var(--primary)_15%,var(--sidebar))]': dropIntent()?.groupId === navigationGroup().id,
                            'cursor-pointer': !navigationGroup().isDefault && !navigationGroup().pending,
                            '!cursor-grabbing [&_*]:!cursor-grabbing': draggedSessionId() !== null || draggedGroupId() !== null,
                          }}
                          onContextMenu={(event) => props.onOpenGroupContextMenu?.(event, navigationGroup().id)}
                          onDragStart={(event) => {
                            if (navigationGroup().isDefault || navigationGroup().pending || !event.dataTransfer) return;
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('application/x-redeven-terminal-group', navigationGroup().id);
                            beginDragPreview(event, 'group', event.currentTarget);
                            setDraggedGroupId(navigationGroup().id);
                            setDraggedSessionId(null);
                            setDropIntent(null);
                            setGroupDropIntent(null);
                          }}
                          onDragEnd={returnDragPreview}
                          onDragOver={(event) => {
                            if (acceptsTerminalGroupDrag(event)) {
                              const rect = event.currentTarget.getBoundingClientRect();
                              const useUpperBoundary = event.clientY < rect.top + rect.height / 2;
                              updateGroupOrderDropIntent(
                                event,
                                navigationGroup(),
                                useUpperBoundary ? 'before' : 'after',
                              );
                              return;
                            }
                            if (navigationGroup().pending || !acceptsTerminalSessionDrag(event)) return;
                            const draggedId = draggedSessionFromEvent(event);
                            if (!draggedId) return;
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                            const sourceGroup = navigationGroups().find((group) => group.itemIds.includes(draggedId));
                            if (sourceGroup?.id === navigationGroup().id && navigationGroup().itemIds.at(-1) === draggedId) {
                              setDropIntent(null);
                              return;
                            }
                            setDropIntent({
                              groupId: navigationGroup().id,
                              beforeSessionId: null,
                              targetSessionId: null,
                              position: 'group',
                            });
                          }}
                          onDrop={(event) => {
                            if (acceptsTerminalGroupDrag(event)) commitGroupDrop(event);
                            else commitDrop(event);
                          }}
                        >
                          <button
                            type="button"
                            class="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring"
                            data-testid={`terminal-group-toggle-${navigationGroup().id}`}
                            data-terminal-group-drag-handle={navigationGroup().id}
                            aria-expanded={navigationGroup().expanded}
                            aria-label={`${navigationGroup().expanded ? i18n.t('terminal.collapseGroup') : i18n.t('terminal.expandGroup')}: ${[navigationGroup().name, navigationGroup().qualifier].filter(Boolean).join(' · ')}`}
                            title={draggedSessionId() || draggedGroupId() ? undefined : `${navigationGroup().name}
${navigationGroup().defaultWorkingDir}`}
                            onClick={() => props.onToggleGroup?.(navigationGroup().id)}
                          >
                            <ChevronRight class="terminal-group-chevron h-3 w-3 shrink-0 text-muted-foreground" />
                            <Show when={navigationGroup().launcher} fallback={
                              <Show when={navigationGroup().expanded} fallback={<FolderIcon size={16} />}><FolderOpenIcon size={16} /></Show>
                            }>{agent => <TerminalAgentGlyph identity={agent()} class="size-4" />}</Show>
                            <span class="min-w-0 truncate text-[var(--floe-type-control)] font-normal">{navigationGroup().name}</span>
                            <Show when={navigationGroup().qualifier}>{qualifier => <span class="shrink-0 text-[length:var(--floe-type-caption)] text-muted-foreground">{qualifier()}</span>}</Show>
                          </button>
                          <Show when={navigationGroup().launcher === 'claude' && props.onEditTitleSettings && !navigationGroup().pending}>
                            <button type="button" aria-haspopup="dialog" data-terminal-claude-naming={navigationGroup().claudeNaming ? 'on' : 'off'}
                              aria-label={i18n.t('terminal.claudeNaming')} title={i18n.t('terminal.claudeNaming')}
                              class="relative flex size-6 shrink-0 items-center justify-center rounded hover:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-sidebar-ring disabled:opacity-50"
                              classList={{'text-primary': navigationGroup().claudeNaming, 'text-muted-foreground': !navigationGroup().claudeNaming}}
                              disabled={!props.connected} onClick={() => props.onEditTitleSettings?.(navigationGroup().id)}>
                              <Wand class="size-3.5" />
                              <Show when={navigationGroup().claudeNaming}><span aria-hidden="true" class="absolute bottom-0.5 end-0.5 size-1 rounded-full bg-current" /></Show>
                            </button>
                          </Show>
                          <button
                            type="button"
                            class="terminal-group-action flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring disabled:cursor-not-allowed"
                            title={navigationGroup().launcher ? i18n.t('terminal.newAgentChat', {agent: TERMINAL_AGENT_CLI_PRESENTATIONS[navigationGroup().launcher!].label}) : i18n.t('terminal.newSessionInGroup', { group: navigationGroup().name })}
                            aria-label={navigationGroup().launcher ? i18n.t('terminal.newAgentChat', {agent: TERMINAL_AGENT_CLI_PRESENTATIONS[navigationGroup().launcher!].label}) : i18n.t('terminal.newSessionInGroup', { group: navigationGroup().name })}
                            onClick={() => props.onCreateSessionInGroup?.(navigationGroup().id)}
                            disabled={navigationGroup().pending}
                          >
                            <Plus class="h-3.5 w-3.5" />
                          </button>
                          <Show when={!navigationGroup().pending}>
                            <button
                              type="button"
                              class="terminal-group-action flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring"
                              aria-label={i18n.t('terminal.groupActions', { group: [navigationGroup().name, navigationGroup().qualifier].filter(Boolean).join(' · ') })}
                              aria-haspopup="menu"
                              data-testid={`terminal-group-actions-${navigationGroup().id}`}
                              onClick={(event) => props.onOpenGroupContextMenu?.(event, navigationGroup().id)}
                            >
                              <MoreHorizontal class="h-3.5 w-3.5" />
                            </button>
                          </Show>
                        </div>
                        <TerminalGroupSessions expanded={navigationGroup().expanded} id={navigationGroup().id}>
                            <TerminalSidebarRows ids={Array.from(itemsByRowKey().keys())}>
                    {(rowKey) => {
                      const item = createMemo<TerminalSessionNavigationItem>(previous => itemsByRowKey().get(rowKey) ?? previous!);
                      const navigationIndex = createMemo(() => props.itemIds.indexOf(item().id));
                      const sidebarActive = () => props.sidebarActiveSessionId === item().id;
                      const committedActive = () => props.activeSessionId === item().id;
                      const agentIdentity = createMemo<TerminalAgentCliIdentity | null>(() => {
                        const avatar = item().avatar;
                        return avatar.kind === 'agent' ? avatar.identity : null;
                      });
                      const agentPresentation = createMemo(() => agentIdentity()
                        ? TERMINAL_AGENT_CLI_PRESENTATIONS[agentIdentity()!]
                        : null);
                      const statusDescription = createMemo(() => describeTerminalSessionNavigationItem(item(), i18n.t));
                      const rowDropIntent = createMemo(() => {
                        const intent = dropIntent();
                        return intent?.targetSessionId === item().id ? intent : null;
                      });
                      return (
                        <div
                          class="relative transition-[translate,opacity] duration-150"
                          classList={{
                            'opacity-35': draggedSessionId() === item().id,
                            'translate-y-[3px]': rowDropIntent()?.position === 'before',
                            '-translate-y-[3px]': rowDropIntent()?.position === 'after',
                          }}
                          data-terminal-tree-child={item().id}
                          data-terminal-session-drop-position={rowDropIntent()?.position}
                          onDragOver={(event) => {
                            if (!acceptsTerminalSessionDrag(event)) return;
                            const draggedId = draggedSessionFromEvent(event);
                            const sessionId = item().id;
                            if (!draggedId || draggedId === sessionId) {
                              setDropIntent(null);
                              return;
                            }
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                            const rect = event.currentTarget.getBoundingClientRect();
                            const useUpperBoundary = event.clientY < rect.top + rect.height / 2;
                            const orderedTargets = navigationGroup().itemIds.filter((candidate) => candidate !== draggedId);
                            const targetIndex = orderedTargets.indexOf(sessionId);
                            const nextTargetSessionId = orderedTargets[targetIndex + 1] ?? null;
                            const nextIntent = useUpperBoundary || !nextTargetSessionId
                              ? {
                                  beforeSessionId: useUpperBoundary ? sessionId : null,
                                  targetSessionId: sessionId,
                                  position: useUpperBoundary ? 'before' as const : 'after' as const,
                                }
                              : {
                                  beforeSessionId: nextTargetSessionId,
                                  targetSessionId: nextTargetSessionId,
                                  position: 'before' as const,
                                };
                            if (navigationGroup().itemIds.includes(draggedId)) {
                              const projected = [...orderedTargets];
                              const projectedIndex = nextIntent.beforeSessionId ? projected.indexOf(nextIntent.beforeSessionId) : -1;
                              projected.splice(projectedIndex >= 0 ? projectedIndex : projected.length, 0, draggedId);
                              if (projected.every((candidate, index) => candidate === navigationGroup().itemIds[index])) {
                                setDropIntent(null);
                                return;
                              }
                            }
                            setDropIntent({
                              groupId: navigationGroup().id,
                              ...nextIntent,
                            });
                          }}
                          onDrop={(event) => {
                            if (acceptsTerminalGroupDrag(event)) commitGroupDrop(event);
                            else commitDrop(event);
                          }}
                        >
                          <Show when={rowDropIntent()} keyed>
                            {(intent) => (
                              <span
                                class={`pointer-events-none absolute -left-[22px] right-0 z-30 flex items-center ${intent.position === 'before' ? '-top-px' : '-bottom-px'}`}
                                data-terminal-session-drop-hint={item().id}
                                data-terminal-session-drop-hint-position={intent.position}
                                aria-hidden="true"
                              >
                                <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                                <span class="h-px min-w-2 flex-1 bg-primary" />
                              </span>
                            )}
                          </Show>
                        <div
                          draggable={item().transitionState === 'none'}
                          onDragStart={(event) => {
                            const target = event.target instanceof Element ? event.target : null;
                            if (!event.dataTransfer || item().transitionState !== 'none' || target?.closest('button:not([data-terminal-session-id]):not([data-terminal-session-drag-handle])')) {
                              event.preventDefault();
                              return;
                            }
                            props.onResetSessionPreview();
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('application/x-redeven-terminal-session', item().id);
                            beginDragPreview(event, 'session', event.currentTarget);
                            setDraggedSessionId(item().id);
                            setDraggedGroupId(null);
                            setDropIntent(null);
                            setGroupDropIntent(null);
                          }}
                          onDragEnd={returnDragPreview}
                          data-terminal-session-row={item().id}
                          aria-grabbed={draggedSessionId() === item().id ? 'true' : 'false'}
                          class={`group relative grid cursor-pointer items-center overflow-hidden rounded-md border border-transparent text-xs transition-[background-color,border-color,color,transform,opacity] duration-150 ${props.mobile
                            ? 'min-h-[64px] grid-cols-[36px_minmax(0,1fr)_44px_44px] gap-x-2 px-2.5 py-1'
                            : 'h-8 grid-cols-[24px_minmax(0,1fr)_24px_24px] gap-x-0.5 pl-4 pr-0.5 py-0'} ${sidebarActive()
                            ? 'bg-[var(--floe-state-selected)] text-sidebar-accent-foreground'
                            : 'bg-transparent text-sidebar-foreground/78 hover:bg-sidebar-accent/45 hover:text-sidebar-accent-foreground'}`}
                          onContextMenu={(event) => props.onOpenContextMenu(event, item())}
                        >
                          <Tooltip
                            content={(
                              <span class="flex max-w-[min(82vw,360px)] flex-col gap-0.5 text-left">
                                <span class="break-words font-semibold">{item().title}</span>
                                <Show when={item().subtitle}>
                                  <span class="break-all text-popover-foreground/75">{item().subtitle}</span>
                                </Show>
                              </span>
                            )}
                            placement="right"
                            anchorClass="!absolute inset-0 z-0 !block"
                            disabled={draggedSessionId() !== null || draggedGroupId() !== null}
                          >
                            <button
                              type="button"
                              class="h-full w-full cursor-pointer rounded-md focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sidebar-ring"
                              data-terminal-session-id={item().id}
                              data-terminal-session-active={sidebarActive() ? 'true' : 'false'}
                              data-terminal-session-index={navigationIndex() + 1}
                              aria-label={`${item().label}: ${item().title}${agentPresentation() ? `, ${agentPresentation()!.label}` : ''}${item().subtitle ? ` ${item().subtitle}` : ''}`}
                              aria-describedby={statusDescription() ? `${props.accessibilityIdPrefix}-session-status-${item().id}` : undefined}
                              aria-current={committedActive() ? 'page' : undefined}
                              onPointerDown={(event) => props.onPreviewSession(event, item().id)}
                              onPointerUp={() => queueMicrotask(props.onResetSessionPreview)}
                              onPointerCancel={props.onResetSessionPreview}
                              onClick={() => props.onSelectSession(item().id)}
                              onKeyDown={(event) => props.onOpenKeyboardMenu(event, item())}
                            >
                              <span class="sr-only">{item().label}</span>
                              <Show when={item().transitionIndicator !== 'none'}>
                                <span class="sr-only" data-terminal-tab-status={item().transitionIndicator} />
                              </Show>
                              <Show when={item().attentionState !== 'none'}>
                                <span class="sr-only" data-terminal-tab-status={item().attentionState} />
                              </Show>
                              <Show when={item().transitionIndicator === 'none' && item().attentionState === 'none'}>
                                <span class="sr-only" data-terminal-tab-status="none" />
                              </Show>
                              <Show when={statusDescription()}>
                                <span class="sr-only" id={`${props.accessibilityIdPrefix}-session-status-${item().id}`}>{statusDescription()}</span>
                              </Show>
                            </button>
                          </Tooltip>
                          <button
                            type="button"
                            tabIndex={-1}
                            draggable={item().transitionState === 'none'}
                            class={`relative z-10 flex shrink-0 cursor-pointer select-none items-center justify-center rounded transition-colors duration-150 hover:bg-sidebar-accent/60 focus:outline-none ${props.mobile ? 'h-9 w-9' : 'h-6 w-6'}`}
                            classList={{ '!cursor-grabbing': draggedSessionId() === item().id }}
                            data-terminal-session-drag-handle={item().id}
                            aria-label={`${item().label}: ${item().title}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              props.onSelectSession(item().id);
                            }}
                          >
                            <Show
                              when={agentIdentity()}
                              fallback={(
                                <span
                                  class="pointer-events-none relative flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground"
                                  data-terminal-session-avatar={item().id}
                                  aria-hidden="true"
                                >
                                  <TerminalSessionChromeIcon avatar={item().avatar} class="h-3 w-3" />
                                  <TerminalSessionTransitionBadge state={item().transitionIndicator} />
                                </span>
                              )}
                            >
                              {(identity) => (
                                <TerminalAgentIdentity
                                  identity={identity()}
                                  sessionId={item().id}
                                  transitionIndicator={item().transitionIndicator}
                                />
                              )}
                            </Show>
                          </button>
                          <span
                            class={`pointer-events-none relative z-10 grid ${props.mobile ? 'min-h-9' : 'h-8'} min-w-0 content-center overflow-hidden text-left`}
                            data-terminal-session-content={item().id}
                          >
                            <span class="flex h-6 min-w-0 items-center gap-1">
                              <span
                                class="min-w-0 flex-1 truncate text-xs font-medium leading-4"
                                data-terminal-session-title={item().id}
                                data-terminal-conversation-phase={item().conversationPhase}
                              >
                                {item().title}
                              </span>
                              <Show when={item().outputState !== 'none' || item().attentionState !== 'none'}>
                                <span class="terminal-session-activity-slot pointer-events-auto flex h-6 w-6 shrink-0 items-center justify-center" data-terminal-output-slot={item().id} data-terminal-attention-slot={item().id}>
                                  <Show
                                    when={item().outputState !== 'none'}
                                    fallback={(
                                      <Show
                                        when={item().attentionState === 'waiting'}
                                        fallback={(
                                          <Show when={item().attentionState === 'unread'}>
                                            <span
                                              class="h-1.5 w-1.5 rounded-full bg-primary forced-colors:border forced-colors:border-current"
                                              data-terminal-attention-state={item().attentionState}
                                              data-terminal-tab-status={item().attentionState}
                                            />
                                          </Show>
                                        )}
                                      >
                                        <Tooltip
                                          content={i18n.t('terminalAgentActivity.userInputRequired')}
                                          placement="top"
                                          delay={0}
                                          clickToToggle
                                          disabled={draggedSessionId() !== null || draggedGroupId() !== null}
                                        >
                                          <button
                                            type="button"
                                            class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-warning transition-colors duration-75 hover:bg-warning/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring forced-colors:border forced-colors:border-current"
                                            aria-label={i18n.t('terminalAgentActivity.userInputRequired')}
                                            data-terminal-attention-trigger={item().id}
                                          >
                                            <span
                                              class="h-2 w-2 rounded-full bg-current shadow-[0_0_0_3px_color-mix(in_srgb,var(--warning)_14%,transparent)]"
                                              data-terminal-attention-state="waiting"
                                              data-terminal-tab-status="waiting"
                                              aria-hidden="true"
                                            />
                                          </button>
                                        </Tooltip>
                                      </Show>
                                    )}
                                  >
                                    <Tooltip
                                      content={terminalActivityTooltip(
                                        item().activitySource === 'semantic' ? 'semantic' : 'output',
                                        item().attentionState === 'unread',
                                        i18n.t,
                                      )}
                                      placement="top"
                                      delay={0}
                                      clickToToggle
                                      disabled={draggedSessionId() !== null || draggedGroupId() !== null}
                                    >
                                      <button
                                        type="button"
                                        class="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-primary transition-colors duration-75 hover:bg-primary/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring forced-colors:border forced-colors:border-current"
                                        aria-label={terminalActivityTooltip(
                                          item().activitySource === 'semantic' ? 'semantic' : 'output',
                                          item().attentionState === 'unread',
                                          i18n.t,
                                        )}
                                        data-terminal-activity-source={item().activitySource}
                                        data-terminal-output-trigger={item().id}
                                      >
                                        <TerminalOutputStatusGlyph
                                          state={item().outputState as Exclude<TerminalSessionOutputState, 'none'>}
                                        />
                                      </button>
                                    </Tooltip>
                                  </Show>
                                </span>
                              </Show>
                            </span>
                            <Show when={props.mobile && item().subtitle}>
                              <span class="flex h-3 min-w-0 max-w-full items-center">
                                <Show when={item().subtitleIcon === 'link'}>
                                  <Link class="mr-1 h-3 w-3 shrink-0 text-muted-foreground/75" aria-hidden="true" />
                                </Show>
                                <span
                                  class="pointer-events-none min-w-0 flex-1 cursor-pointer truncate text-[10px] leading-3 text-muted-foreground/75"
                                  data-terminal-session-path={item().id}
                                  data-testid={`terminal-session-path-${item().id}`}
                                >
                                  {item().subtitle}
                                </span>
                              </span>
                            </Show>
                          </span>
                          <button type="button" class="terminal-session-close relative z-20 flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                            disabled={!item().closable || (!props.connected && item().failureKind !== "creation")} data-terminal-session-close={item().id} aria-label={i18n.t('terminal.close') + ': ' + item().title} title={i18n.t('terminal.close')}
                            onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); props.onCloseSession(item().id); }}><X class="h-3 w-3" /></button>
                          <button type="button" class={`terminal-session-more relative z-20 flex cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent ${props.mobile ? 'h-11 w-11' : 'h-6 w-6'}`}
                            data-testid={`terminal-session-actions-${item().id}`}
                            aria-label={`${i18n.t('common.actions.more')}: ${item().title}`}
                            aria-haspopup="menu"
                            onClick={(event) => props.onOpenContextMenu(event, item())}>
                            <MoreHorizontal class={props.mobile ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
                          </button>
                        </div>
                        </div>
                      );
                    }}
                            </TerminalSidebarRows>
                        </TerminalGroupSessions>
                      </div>
                    ); }}
                  </TerminalSidebarRows>
                  <div
                    class="relative min-h-6 flex-1"
                    data-terminal-group-list-end
                    onDragOver={(event) => {
                      if (!acceptsTerminalGroupDrag(event)) return;
                      const draggedId = draggedGroupFromEvent(event);
                      const originalOrder = navigationGroups()
                        .filter((group) => !group.isDefault && !group.pending)
                        .map((group) => group.id);
                      if (!draggedId || !originalOrder.includes(draggedId) || originalOrder.at(-1) === draggedId) {
                        setGroupDropIntent(null);
                        return;
                      }
                      event.preventDefault();
                      event.stopPropagation();
                      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                      setGroupDropIntent({
                        beforeGroupId: null,
                        targetGroupId: null,
                        position: 'after',
                      });
                    }}
                    onDrop={commitGroupDrop}
                  >
                    <Show when={groupDropIntent()?.targetGroupId === null}>
                      <span
                        class="pointer-events-none absolute left-1 right-1 top-1 z-40 flex items-center"
                        data-terminal-group-list-end-drop-hint
                        aria-hidden="true"
                      >
                        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        <span class="h-px min-w-2 flex-1 bg-primary" />
                      </span>
                    </Show>
                  </div>
                  <Show when={navigationGroups().length === 0}>
                    <div class="rounded-md border border-sidebar-border/70 bg-sidebar-accent/25 px-2.5 py-3 text-xs text-muted-foreground">
                      {props.emptyListLoading
                        ? i18n.t('terminal.loadingSessions')
                        : props.filterQuery.trim()
                          ? i18n.t('terminal.noMatchingSessions')
                          : i18n.t('terminal.noSessionsTitle')}
                    </div>
                  </Show>
                </SidebarItemList>
              </div>
            </SidebarSection>
            <Show when={props.footerActions}>
              <div class="terminal-navigation-footer flex items-center justify-end gap-1">
                {props.footerActions}
              </div>
            </Show>
            <span class="sr-only" aria-live="polite" data-terminal-drag-announcement>
              {draggedSessionId() ? dropAnnouncement() : ''}
            </span>
            </div>
          </SidebarContent>
        </Sidebar>
      </div>
    </>
  );
}
