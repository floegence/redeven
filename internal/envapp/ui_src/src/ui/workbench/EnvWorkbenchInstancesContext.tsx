import { createContext, useContext, type Accessor } from 'solid-js';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import type { WorkbenchWidgetType } from '@floegence/floe-webapp-core/workbench';
import type { TerminalSessionInfo } from '../protocol/redeven_v1/sdk/terminal';
import type { SemanticTerminalViewportHandle } from '../widgets/semanticTerminalViewport';

import type {
  RedevenWorkbenchTerminalGeometryPreferences,
  RedevenWorkbenchTerminalPanelState,
  WorkbenchOpenFileBrowserRequest,
  WorkbenchOpenFilePreviewRequest,
  WorkbenchOpenTerminalRequest,
} from './workbenchInstanceState';
import type { RuntimeWorkbenchGitDiffTarget, RuntimeWorkbenchPluginWidgetState, RuntimeWorkbenchPreviewItem } from './runtimeWorkbenchLayout';

export type EnvWorkbenchInstancesContextValue = Readonly<{
  terminalWidgets: Accessor<readonly import('../widgets/terminalWidgetViews').TerminalWidgetLocation[]>;
  focusTerminalWidget: (id: string) => boolean;
  moveTerminal: (move: import('../widgets/terminalWidgetViews').TerminalMove) => Promise<void>;
  latestWidgetIdByType: Accessor<Partial<Record<WorkbenchWidgetType, string>>>;
  markLatestWidget: (type: WorkbenchWidgetType, widgetId: string) => void;
  terminalPanelState: (widgetId: string) => RedevenWorkbenchTerminalPanelState;
  terminalGeometryPreferences: (widgetId: string) => RedevenWorkbenchTerminalGeometryPreferences;
  updateTerminalGeometryPreferences: (
    widgetId: string,
    updater: (
      previous: RedevenWorkbenchTerminalGeometryPreferences,
    ) => RedevenWorkbenchTerminalGeometryPreferences,
  ) => Promise<void>;
  updateTerminalPanelState: (
    widgetId: string,
    updater: (
      previous: RedevenWorkbenchTerminalPanelState,
    ) => RedevenWorkbenchTerminalPanelState,
  ) => void;
  createTerminalSession: (widgetId: string, name: string | undefined, workingDir: string, groupId: string, useGroupLauncher?: boolean) => Promise<TerminalSessionInfo | null>;
  deleteTerminalSession: (widgetId: string, sessionId: string) => Promise<void>;
  registerTerminalViewport: (
    widgetId: string,
    sessionId: string,
    viewport: SemanticTerminalViewportHandle | null,
  ) => void;
  registerTerminalSurface: (widgetId: string, sessionId: string, surface: HTMLDivElement | null) => void;
  terminalOpenRequest: (widgetId: string) => WorkbenchOpenTerminalRequest | null;
  dispatchTerminalOpenRequest: (request: WorkbenchOpenTerminalRequest) => void;
  consumeTerminalOpenRequest: (requestId: string) => void;
  fileBrowserOpenRequest: (widgetId: string) => WorkbenchOpenFileBrowserRequest | null;
  dispatchFileBrowserOpenRequest: (request: WorkbenchOpenFileBrowserRequest) => void;
  consumeFileBrowserOpenRequest: (requestId: string) => void;
  updateFileBrowserPath: (widgetId: string, path: string, rootId?: string) => void;
  gitDiffTarget: (widgetId: string) => RuntimeWorkbenchGitDiffTarget | null;
  previewItem: (widgetId: string) => FileItem | null;
  pendingSyncedPreviewItem: (widgetId: string) => RuntimeWorkbenchPreviewItem | null;
  setPendingSyncedPreviewItem: (widgetId: string, item: RuntimeWorkbenchPreviewItem | null) => void;
  updatePreviewItem: (widgetId: string, item: FileItem | null) => void;
  previewOpenRequest: (widgetId: string) => WorkbenchOpenFilePreviewRequest | null;
  dispatchPreviewOpenRequest: (request: WorkbenchOpenFilePreviewRequest) => void;
  consumePreviewOpenRequest: (requestId: string) => void;
  registerWidgetRemoveGuard: (widgetId: string, guard: (() => boolean) | null) => void;
  pluginSurfaceState: (widgetId: string) => RuntimeWorkbenchPluginWidgetState | null;
  registerPluginSurfaceClose: (widgetId: string, close: (() => Promise<boolean>) | null) => void;
  removeWidget: (widgetId: string) => void;
  requestWidgetRemoval: (widgetId: string) => void;
  updateWidgetTitle: (widgetId: string, title: string) => void;
}>;

export const EnvWorkbenchInstancesContext = createContext<EnvWorkbenchInstancesContextValue>();

export function useEnvWorkbenchInstancesContext(): EnvWorkbenchInstancesContextValue {
  const ctx = useContext(EnvWorkbenchInstancesContext);
  if (!ctx) {
    throw new Error('EnvWorkbenchInstancesContext is missing');
  }
  return ctx;
}
