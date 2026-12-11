import { createContext, useContext, type Accessor } from 'solid-js';
import type { WorkbenchCanvasWidgetPlacement } from '@floegence/floe-webapp-core/workbench';

import type { AppConfirmationQueue } from '../apps/AppConfirmationQueue';
import type { AppSurfacePlacementCoordinator } from '../apps/appPlatform';
import type { AppSurfaceLaunchTarget } from '../apps/appTypes';
import type { AppSurfaceResolver } from '../apps/AppSurfaceContainer';

export type WorkbenchPluginSurfaceController = Readonly<{
  open: (target: AppSurfaceLaunchTarget, placement?: WorkbenchCanvasWidgetPlacement) => Promise<void>;
  releasePlugin: (appInstanceID: string) => Promise<void>;
  releaseAll: () => Promise<void>;
  focus: (target: AppSurfaceLaunchTarget) => void;
}>;

export type WorkbenchPluginSurfaceContextValue = Readonly<{
  coordinator: AppSurfacePlacementCoordinator;
  confirmationQueue: AppConfirmationQueue;
  workbenchVisible: Accessor<boolean>;
  resolveTarget: (target: AppSurfaceLaunchTarget) => AppSurfaceLaunchTarget | null;
  resolveSurface?: AppSurfaceResolver;
  refreshInventory?: () => Promise<boolean>;
  onOpenPluginDetails: (inventoryKey: string) => void;
  onRetirementError: (error: unknown) => void;
}>;

export const WorkbenchPluginSurfaceContext = createContext<WorkbenchPluginSurfaceContextValue>();

export function useWorkbenchPluginSurfaceContext(): WorkbenchPluginSurfaceContextValue | undefined {
  return useContext(WorkbenchPluginSurfaceContext);
}
