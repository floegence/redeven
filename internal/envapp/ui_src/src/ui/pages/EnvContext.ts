import type { FlowerTurnLauncherSubmitInput } from '../../../../../flower_ui/src/FlowerTurnLauncherWindow';
import { createContext, useContext, type Resource } from 'solid-js';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import type {
  FlowerSurfaceAdapter,
  FlowerComposerDraftCoordinator,
  FlowerLinkedContextPathOpenRequest,
  FlowerThreadFocusRequest,
  FlowerTurnLauncherAnchor,
  FlowerTurnLauncherIntent,
} from '../../../../../flower_ui/src';
import type { EnvironmentDetail, LocalRuntimeInfo } from '../services/controlplaneApi';
import type { RuntimeWorkbenchGitDiffTarget } from '../workbench/runtimeWorkbenchLayout';
import type { FilePreviewOpenOptions } from '../widgets/FilePreviewContext';
import type { FlowerCanonicalReferenceNavigationTarget } from '../flower/linkedContextNavigation';
import type { FlowerWorkingDirectoryNavigation } from '../flower/workingDirectoryNavigation';
import type { AIReadinessController } from '../flower/aiReadiness';
import type { AppSurfaceLaunchTarget } from '../apps/appTypes';
import type {
  EnvFileBrowserSurfacePayload,
  EnvOpenSurfaceOptions,
  EnvSurfaceId,
  EnvTerminalSurfacePayload,
  EnvViewMode,
  EnvWorkbenchHandoffAnchor,
  EnvWorkbenchSurfaceOpenStrategy,
} from '../envViewMode';

export type EnvSettingsSection = import('../../../../../settings_ui/src/settingsSession').SettingsSection;

export type EnvSettingsOrigin =
  | {
      kind: 'flower';
      returnSurfaceId: EnvSurfaceId;
    }
  | null;

export type OpenEnvSettingsOptions = {
  origin?: EnvSettingsOrigin;
  resource?: string;
};

export type SetEnvViewModeOptions = {
  surfaceId?: EnvSurfaceId;
  focusSurface?: boolean;
  requestWorkbenchOverview?: boolean;
};

export type EnvWorkbenchSurfaceActivationRequest = {
  requestId: string;
  surfaceId: EnvSurfaceId;
  widgetId?: string;
  focus?: boolean;
  ensureVisible?: boolean;
  centerViewport?: boolean;
  openStrategy?: EnvWorkbenchSurfaceOpenStrategy;
  workbenchAnchor?: EnvWorkbenchHandoffAnchor;
  terminalPayload?: EnvTerminalSurfacePayload;
  fileBrowserPayload?: EnvFileBrowserSurfacePayload;
};

export type EnvWorkbenchFilePreviewActivationRequest = {
  location?: import('../widgets/FilePreviewContext').FilePreviewLocation;
  requestId: string;
  item: FileItem;
  focus?: boolean;
  ensureVisible?: boolean;
  centerViewport?: boolean;
  openStrategy?: EnvWorkbenchSurfaceOpenStrategy | 'same_file_or_create';
};

export type EnvWorkbenchOverviewEntryRequest = {
  requestId: string;
  reason: 'mode_switch';
};

export type OpenTerminalInDirectoryRequest = {
  requestId: string;
  workingDir: string;
  preferredName?: string;
  targetMode: EnvViewMode;
};

export type RevealHostApplicationRequest = { requestId: string; applicationID: string; environmentID: string };

export type EnvContextValue = {
  browserEditorSetupSession?: import('../services/browserEditorSetupSession').BrowserEditorSetupSession;
  hostApplicationOperationSession?: import('../services/hostApplicationOperationSession').HostApplicationOperationSession;
  containerOperationSession?: import('../services/containerOperationSession').ContainerOperationSession;
  hostApplicationSetupSession?: import('../services/hostApplicationSetupSession').HostApplicationSetupSession;
  managedServiceSession?: import('../services/managedServiceSession').ManagedServiceSession;
  resourceCacheAccess?: () => import('../services/envResourceCache').EnvResourceCacheAccess;
  flowerDraftCoordinator?: FlowerComposerDraftCoordinator;
  flowerScopeKey?: () => string;
  flowerModelReadResource?: import('../../../../../flower_ui/src/modelDirectory').FlowerModelReadResource;
  aiReadinessController?: AIReadinessController;
  env_id: () => string;
  env: Resource<EnvironmentDetail | null>;
  localRuntime: () => LocalRuntimeInfo | null;
  connect: () => Promise<void>;
  connecting: () => boolean;

  viewMode: () => EnvViewMode;
  setViewMode: (mode: EnvViewMode, options?: SetEnvViewModeOptions) => void;
  activeSurface: () => EnvSurfaceId;
  lastActivitySurface: () => EnvSurfaceId;
  openSurface: (surfaceId: EnvSurfaceId, options?: EnvOpenSurfaceOptions) => void;
  goActivity: (surfaceId: EnvSurfaceId) => void;
  workbenchSurfaceActivationSeq: () => number;
  workbenchSurfaceActivation: () => EnvWorkbenchSurfaceActivationRequest | null;
  consumeWorkbenchSurfaceActivation: (requestId: string) => void;
  workbenchOverviewEntrySeq: () => number;
  workbenchOverviewEntry: () => EnvWorkbenchOverviewEntryRequest | null;
  consumeWorkbenchOverviewEntry: (requestId: string) => void;
  openFileDiff: (target: RuntimeWorkbenchGitDiffTarget) => void;
  workbenchGitDiffActivation: () => { requestId: string; target: RuntimeWorkbenchGitDiffTarget } | null;
  consumeWorkbenchGitDiffActivation: (requestId: string) => void;
  workbenchFilePreviewActivationSeq: () => number;
  workbenchFilePreviewActivation: () => EnvWorkbenchFilePreviewActivationRequest | null;
  consumeWorkbenchFilePreviewActivation: (requestId: string) => void;
  filesSidebarOpen: () => boolean;
  setFilesSidebarOpen: (open: boolean) => void;
  toggleFilesSidebar: () => void;
  terminalSessionsOpen?: () => boolean;
  setTerminalSessionsOpen?: (open: boolean) => void;
  terminalSessionsTrigger?: () => HTMLButtonElement | null;

  settingsSeq: () => number;
  bumpSettingsSeq: () => void;
  setFlowerWorkbenchHost?: (host: HTMLElement | null, foreground: boolean) => void;
  openSettings: (section?: EnvSettingsSection, options?: OpenEnvSettingsOptions) => void;
  settingsOpen?: () => boolean;
  settingsOrigin: () => EnvSettingsOrigin;
  createSettingsFlowerAdapter?: (lifetime: { signal: AbortSignal; isAvailable: () => boolean }) => Promise<FlowerSurfaceAdapter>;
  returnFromSettingsOrigin: () => void;
  debugConsoleEnabled: () => boolean;
  setDebugConsoleEnabled: (enabled: boolean) => void;
  openDebugConsole: (options?: { query?: string }) => void;
  settingsFocusSeq: () => number;
  settingsFocusSection: () => EnvSettingsSection | null;

  openFlowerTurnLauncher: (intent: FlowerTurnLauncherIntent, anchor?: FlowerTurnLauncherAnchor) => void;
  sendFlowerTurn: (input: FlowerTurnLauncherSubmitInput, threadID?: string) => Promise<string>;
  openFlowerConversation: (threadID: string) => void;
  projectAppInventory?: () => {
    state: 'loading' | 'ready' | 'error';
    items: readonly { appInstanceID: string; displayName: string; launchTarget?: AppSurfaceLaunchTarget }[];
  };
  refreshProjectApps?: () => Promise<boolean>;
  openProjectApp?: (target: AppSurfaceLaunchTarget) => Promise<void>;
  activatePluginSurface?: (source: HTMLElement) => void;
  revealHostApplication?: (applicationID: string) => void;
  revealHostApplicationRequest?: () => RevealHostApplicationRequest | null;
  consumeRevealHostApplicationRequest?: (requestID: string) => void;
  openTerminalInDirectoryRequestSeq: () => number;
  openTerminalInDirectoryRequest: () => OpenTerminalInDirectoryRequest | null;
  openTerminalInDirectory: (
    workingDir: string,
    options?: {
      preferredName?: string;
      openStrategy?: EnvWorkbenchSurfaceOpenStrategy;
      /** Null selects the viewport center; omission retains contextual pointer placement. */
      workbenchAnchor?: EnvWorkbenchHandoffAnchor | null;
    },
  ) => void;
  openFileBrowserAtPath: (
    path: string,
    options?: {
      homePath?: string;
      title?: string;
      openStrategy?: EnvWorkbenchSurfaceOpenStrategy;
    },
  ) => Promise<void>;
  openFilePreview: (
    item: FileItem,
    options?: FilePreviewOpenOptions,
  ) => Promise<void>;
  flowerWorkingDirectoryActions?: FlowerWorkingDirectoryNavigation;
  openDocument?: FlowerSurfaceAdapter['openDocument'];
  openFlowerMessageFile?: FlowerSurfaceAdapter['openMessageFile'];
  openFlowerMessageURL?: FlowerSurfaceAdapter['openMessageURL'];
  openFlowerCanonicalReferenceTarget?: (target: FlowerCanonicalReferenceNavigationTarget) => Promise<void>;
  openFlowerLinkedFilePreview: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
  openFlowerLinkedDirectoryBrowser: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
  consumeOpenTerminalInDirectoryRequest: (requestId: string) => void;

  aiThreadFocusRequest: () => FlowerThreadFocusRequest | null;
  focusAIThread: (threadId: string) => void;
  consumeAIThreadFocusRequest: (requestId: string) => void;
};

export const EnvContext = createContext<EnvContextValue>();

export function useEnvContext(): EnvContextValue {
  const ctx = useContext(EnvContext);
  if (!ctx) {
    throw new Error('EnvContext is missing');
  }
  return ctx;
}
