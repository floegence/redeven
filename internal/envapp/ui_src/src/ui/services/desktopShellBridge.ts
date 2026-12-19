import type { FilePreviewWindowRequest, FilePreviewWindowResponse } from '../../../../../../desktop/src/shared/filePreviewWindow';
import type { HostApplicationComponentsRequest, HostApplicationComponentsResult, HostApplicationComponentsProgress } from '../../../../../../desktop/src/shared/hostApplicationComponents';
import type { DesktopDeploymentRequest, DesktopDeploymentResult, DesktopDeploymentProgress } from '../../../../../../desktop/src/shared/remoteDesktopDeployment';
import {
  normalizeDesktopShellWindowCommandResponse,
  type DesktopShellWindowCommandResponse,
} from '../../../../../../desktop/src/shared/desktopShellWindowCommandIPC';
import {
  type DesktopShellOpenCodespaceWindowRequest,
} from '../../../../../../desktop/src/shared/desktopShellCodespaceWindowIPC';
import type { DesktopShellOpenWebServiceWindowRequest } from '../../../../../../desktop/src/shared/desktopShellWebServiceWindowIPC';
import type { DesktopShellOpenServiceCanvasWindowRequest, DesktopShellOpenServiceCanvasWindowResponse } from '../../../../../../desktop/src/shared/desktopShellServiceCanvasWindowIPC';
import type { HostApplicationPreparationRequest, HostApplicationPreparationResult } from '../../../../../../desktop/src/shared/hostApplicationPreparation';
import {
  normalizeDesktopShellRuntimeActionResponse,
  normalizeDesktopShellRuntimeMaintenanceContext,
  type DesktopShellRuntimeActionResponse,
  type DesktopShellRuntimeMaintenanceContext,
  type DesktopShellRuntimeMaintenanceMethod,
} from '../../../../../../desktop/src/shared/desktopShellRuntimeIPC';

export type DesktopShellExternalURLOpenResult = Readonly<{
  ok: boolean;
  message?: string;
}>;

export type DesktopShellCodespaceWindowOpenRequest = DesktopShellOpenCodespaceWindowRequest;

export type DesktopShellCodespaceWindowOpenResult = Readonly<{
  ok: boolean;
  message?: string;
}>;

export type DesktopRuntimeMaintenanceResult = Readonly<{
  ok: boolean;
  started: boolean;
  message?: string;
}>;

export type RuntimeMaintenanceContext = DesktopShellRuntimeMaintenanceContext;

export interface DesktopShellBridge {
  storageLocations?: () => Promise<readonly import("../../../../../../desktop/src/shared/desktopStorage").DesktopStorageLocation[]>;
  releaseAskFlowerSource?: () => void;
  onAskFlowerSource?: (listener: (value: import('../../../../../../desktop/src/shared/manualScreenshotIPC').DesktopAskFlowerSource) => void) => () => void;
  captureSourceScreenshot?: (id: string) => Promise<{ png: Uint8Array }>;
  captureScreenshot?: import("../../../../../flower_ui/src/manualScreenshot").ScreenshotBridge;
  onManagedEntranceRequest?: (listener: (request: import('../../../../../../desktop/src/shared/desktopShellWebServiceWindowIPC').ManagedEntrancePreparationRequest) => Promise<unknown>) => () => void;
  remoteDesktopDeployment?: (request: DesktopDeploymentRequest) => Promise<DesktopDeploymentResult>;
  onRemoteDesktopDeploymentProgress?: (listener: (value: DesktopDeploymentProgress) => void) => () => void;
  onOpenDocument?: (listener: (target: { id: string; proposalID?: string }) => void) => () => void;
  onHostApplicationSettings?: (listener: () => void) => () => void;
  onRemoteDesktopFiles?: (listener: () => void) => () => void;
  openConnectionCenter?: () => Promise<void>;
  openAdvancedSettings?: () => Promise<void>;
  openFlowerSettings?: () => Promise<void>;
  openWindow?: (kind: unknown) => Promise<void>;
  performWindowCommand?: (command: unknown) => Promise<DesktopShellWindowCommandResponse>;
  minimizeWindow?: () => Promise<DesktopShellWindowCommandResponse>;
  closeWindow?: () => Promise<DesktopShellWindowCommandResponse>;
  toggleMaximizeWindow?: () => Promise<DesktopShellWindowCommandResponse>;
  toggleFullScreenWindow?: () => Promise<DesktopShellWindowCommandResponse>;
  openExternalURL?: (url: string) => Promise<DesktopShellExternalURLOpenResult>;
  openCodespaceWindow?: (request: DesktopShellCodespaceWindowOpenRequest) => Promise<DesktopShellCodespaceWindowOpenResult>;
  openWebServiceWindow?: (request: DesktopShellOpenWebServiceWindowRequest) => Promise<DesktopShellCodespaceWindowOpenResult>;
  openFilePreviewWindow?: (request: FilePreviewWindowRequest) => Promise<FilePreviewWindowResponse>;
  openServiceCanvasWindow?: (request: DesktopShellOpenServiceCanvasWindowRequest) => Promise<DesktopShellOpenServiceCanvasWindowResponse>;
  applicationComponents?: (request: HostApplicationComponentsRequest) => Promise<HostApplicationComponentsResult>;
  onApplicationComponentsProgress?: (listener: (value: HostApplicationComponentsProgress) => void) => () => void;
  applicationPreparation?: (request: HostApplicationPreparationRequest) => Promise<HostApplicationPreparationResult>;
  onApplicationPreparationClosed?: (listener: (id: string) => void) => () => void;
  openDashboard?: () => Promise<DesktopShellExternalURLOpenResult>;
  getRuntimeMaintenanceContext?: () => Promise<DesktopShellRuntimeMaintenanceContext>;
  notifyRuntimeMaintenanceStarted?: (kind: 'restart' | 'update') => void;
  performRuntimeMaintenanceAction?: (request: unknown) => Promise<DesktopRuntimeMaintenanceResult>;
  manageDesktopUpdate?: () => Promise<DesktopRuntimeMaintenanceResult>;
}

declare global {
  interface Window {
    redevenDesktopShell?: DesktopShellBridge;
  }
}

function desktopShellBridge(): DesktopShellBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const candidate = window.redevenDesktopShell;
  if (
    !candidate
    || (
      typeof candidate.openConnectionCenter !== 'function'
      && typeof candidate.remoteDesktopDeployment !== 'function'
      && typeof candidate.openAdvancedSettings !== 'function'
      && typeof candidate.openFlowerSettings !== 'function'
      && typeof candidate.openWindow !== 'function'
      && typeof candidate.performWindowCommand !== 'function'
      && typeof candidate.minimizeWindow !== 'function'
      && typeof candidate.closeWindow !== 'function'
      && typeof candidate.toggleMaximizeWindow !== 'function'
      && typeof candidate.toggleFullScreenWindow !== 'function'
      && typeof candidate.openExternalURL !== 'function'
      && typeof candidate.openCodespaceWindow !== 'function'
      && typeof candidate.openWebServiceWindow !== 'function'
      && typeof candidate.openFilePreviewWindow !== 'function'
      && typeof candidate.openServiceCanvasWindow !== 'function'
      && typeof candidate.openDashboard !== 'function'
      && typeof candidate.getRuntimeMaintenanceContext !== 'function'
      && typeof candidate.notifyRuntimeMaintenanceStarted !== 'function'
      && typeof candidate.performRuntimeMaintenanceAction !== 'function'
      && typeof candidate.manageDesktopUpdate !== 'function'
    )
  ) {
    return null;
  }

  return candidate;
}

export function desktopShellBridgeAvailable(): boolean {
  return desktopShellBridge() !== null;
}

export async function remoteDesktopDeploymentInDesktopShell(request: DesktopDeploymentRequest): Promise<DesktopDeploymentResult> {
  return await desktopShellBridge()?.remoteDesktopDeployment?.(request) ?? { ok: false, code: 'unsupported_target' };
}
export function onRemoteDesktopDeploymentProgress(listener: (value: DesktopDeploymentProgress) => void): () => void {
  return desktopShellBridge()?.onRemoteDesktopDeploymentProgress?.(listener) ?? (() => {});
}

export async function openConnectionCenter(): Promise<boolean> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return false;
  }

  if (typeof bridge.openConnectionCenter === 'function') {
    await bridge.openConnectionCenter();
    return true;
  }
  if (typeof bridge.openWindow === 'function') {
    await bridge.openWindow('connection_center');
    return true;
  }
  return false;
}

export async function openAdvancedSettings(): Promise<boolean> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return false;
  }

  if (typeof bridge.openAdvancedSettings === 'function') {
    await bridge.openAdvancedSettings();
    return true;
  }
  if (typeof bridge.openWindow === 'function') {
    await bridge.openWindow('settings');
    return true;
  }
  return openConnectionCenter();
}

export async function openFlowerSettings(): Promise<boolean> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return false;
  }
  if (typeof bridge.openFlowerSettings === 'function') {
    await bridge.openFlowerSettings();
    return true;
  }
  if (typeof bridge.openWindow === 'function') {
    await bridge.openWindow('flower_settings');
    return true;
  }
  return false;
}

export async function minimizeDesktopWindow(): Promise<DesktopShellWindowCommandResponse | null> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return null;
  }

  if (typeof bridge.minimizeWindow === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.minimizeWindow());
  }
  if (typeof bridge.performWindowCommand === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.performWindowCommand('minimize'));
  }
  return null;
}

export async function closeDesktopWindow(): Promise<DesktopShellWindowCommandResponse | null> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return null;
  }

  if (typeof bridge.closeWindow === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.closeWindow());
  }
  if (typeof bridge.performWindowCommand === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.performWindowCommand('close'));
  }
  return null;
}

export async function toggleDesktopWindowMaximize(): Promise<DesktopShellWindowCommandResponse | null> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return null;
  }

  if (typeof bridge.toggleMaximizeWindow === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.toggleMaximizeWindow());
  }
  if (typeof bridge.performWindowCommand === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.performWindowCommand('toggle_maximize'));
  }
  return null;
}

export async function toggleDesktopWindowFullScreen(): Promise<DesktopShellWindowCommandResponse | null> {
  const bridge = desktopShellBridge();
  if (!bridge) {
    return null;
  }

  if (typeof bridge.toggleFullScreenWindow === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.toggleFullScreenWindow());
  }
  if (typeof bridge.performWindowCommand === 'function') {
    return normalizeDesktopShellWindowCommandResponse(await bridge.performWindowCommand('toggle_full_screen'));
  }
  return null;
}

export function desktopShellExternalURLOpenAvailable(): boolean {
  const bridge = desktopShellBridge();
  return Boolean(bridge && typeof bridge.openExternalURL === 'function');
}

export function desktopShellCodespaceWindowOpenAvailable(): boolean {
  const bridge = desktopShellBridge();
  return Boolean(bridge && typeof bridge.openCodespaceWindow === 'function');
}

export function desktopShellWebServiceWindowOpenAvailable(): boolean {
  const bridge = desktopShellBridge();
  return Boolean(bridge && typeof bridge.openWebServiceWindow === 'function');
}

export async function openExternalURLInDesktopShell(url: string): Promise<DesktopShellExternalURLOpenResult | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.openExternalURL !== 'function') {
    return null;
  }
  return bridge.openExternalURL(url);
}

export async function openCodespaceWindowInDesktopShell(
  request: DesktopShellCodespaceWindowOpenRequest,
): Promise<DesktopShellCodespaceWindowOpenResult | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.openCodespaceWindow !== 'function') {
    return null;
  }
  return bridge.openCodespaceWindow(request);
}

export async function openWebServiceWindowInDesktopShell(
  request: DesktopShellOpenWebServiceWindowRequest,
): Promise<DesktopShellCodespaceWindowOpenResult | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.openWebServiceWindow !== 'function') return null;
  return bridge.openWebServiceWindow(request);
}

export function desktopShellServiceCanvasWindowOpenAvailable(): boolean {
  return typeof desktopShellBridge()?.openServiceCanvasWindow === 'function';
}

export async function openServiceCanvasWindowInDesktopShell(request: DesktopShellOpenServiceCanvasWindowRequest): Promise<DesktopShellOpenServiceCanvasWindowResponse | null> {
  return desktopShellBridge()?.openServiceCanvasWindow?.(request) ?? null;
}

export async function openDashboardInDesktopShell(): Promise<DesktopShellExternalURLOpenResult | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.openDashboard !== 'function') {
    return null;
  }
  return bridge.openDashboard();
}

export async function getRuntimeMaintenanceContextFromDesktopShell(): Promise<DesktopShellRuntimeMaintenanceContext | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.getRuntimeMaintenanceContext !== 'function') {
    return null;
  }
  return normalizeDesktopShellRuntimeMaintenanceContext(await bridge.getRuntimeMaintenanceContext());
}

export function notifyRuntimeMaintenanceStartedInDesktopShell(kind: 'restart' | 'update'): void {
  const bridge = desktopShellBridge();
  bridge?.notifyRuntimeMaintenanceStarted?.(kind);
}

export async function performRuntimeMaintenanceActionInDesktopShell(
  request: Readonly<{ action: 'restart' | 'upgrade'; target_version?: string }>,
): Promise<DesktopShellRuntimeActionResponse | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.performRuntimeMaintenanceAction !== 'function') {
    return null;
  }
  return normalizeDesktopShellRuntimeActionResponse(await bridge.performRuntimeMaintenanceAction(request));
}

export function runtimeMaintenanceMethodUsesDesktop(method: DesktopShellRuntimeMaintenanceMethod): boolean {
  return method === 'host_device_handoff';
}

export async function manageDesktopUpdate(): Promise<DesktopRuntimeMaintenanceResult | null> {
  const bridge = desktopShellBridge();
  if (!bridge || typeof bridge.manageDesktopUpdate !== 'function') {
    return null;
  }
  return bridge.manageDesktopUpdate();
}

export async function getDesktopStorageLocations() { return await desktopShellBridge()?.storageLocations?.() ?? []; }
