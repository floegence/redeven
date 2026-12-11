import { registerFlowerPageReader } from '../flower/FlowerContextSource';
import { Show, type Accessor, type JSX } from 'solid-js';

import type { AppConfirmationQueue } from './AppConfirmationQueue';
import type { AppSurfacePlacementCoordinator } from './appPlatform';
import type { AppSurfaceLaunchTarget } from './appTypes';
import { AppSurfaceContainer, type AppSurfaceResolver } from './AppSurfaceContainer';

export type ActivityAppSurfacePageProps = Readonly<{
  foreground: boolean;
  resolveSurface?: AppSurfaceResolver;
  refreshInventory?: () => Promise<boolean>;
  coordinator: AppSurfacePlacementCoordinator;
  confirmationQueue: AppConfirmationQueue;
  target: Accessor<AppSurfaceLaunchTarget | null>;
  registerClose: (close: (() => Promise<boolean>) | null) => void;
  onRetirementError: (error: unknown) => void;
}>;

export function ActivityAppSurfacePage(props: ActivityAppSurfacePageProps): JSX.Element {
  registerFlowerPageReader(() => ({ app_id: props.target()?.appID, app_instance_id: props.target()?.appInstanceID, surface_id: props.target()?.surfaceID }));

  return (
    <div class="h-full min-h-0 w-full" data-activity-app-surface-page>
      <Show when={props.target()}>
        {(target) => (
          <AppSurfaceContainer resolveSurface={props.resolveSurface} refreshInventory={props.refreshInventory}
            coordinator={props.coordinator}
            confirmationQueue={props.confirmationQueue}
            target={target()}
            visible={props.foreground}
            registerClose={props.registerClose}
            onRetirementError={props.onRetirementError}
          />
        )}
      </Show>
    </div>
  );
}
