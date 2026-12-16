import { normalizeDesktopRuntimeTargetID, type DesktopRuntimeTargetID } from '../shared/desktopRuntimePlacement';
import { matchesEnvironmentSearch, filterEnvironmentFacts } from '../envcenter/core';
import { buildRuntimeConnectionRows, connectionAddressRows, reportedRuntimeURLs, type DesktopConnectionRow } from '../shared/desktopEnvironmentConnection';
import type {
  DesktopEnvironmentEntry,
  DesktopLauncherSurface,
  DesktopLocalEnvironmentStateRoute,
  DesktopWelcomeSnapshot,
} from '../shared/desktopLauncherIPC';
import type { DesktopI18n, DesktopTranslationKey } from '../shared/i18n';
import { desktopControlPlaneKey, type DesktopControlPlaneSummary } from '../shared/cloud';
import type { DesktopControlPlaneSyncState } from '../shared/providerEnvironmentState';
import {
  runtimeServiceAllowsOpenAttempt,
  runtimeServiceOpenReadinessLabel,
  runtimeServiceIsOpenable,
  runtimeServiceNeedsRuntimeUpdate,
  type RuntimeServiceSnapshot,
} from '../shared/runtimeService';
import {
  desktopGatewayCanManageService,
  desktopGatewayConnectionKindLabel,
  desktopGatewayNeedsResolution,
  desktopGatewaySourceID,
  desktopGatewayStatusLabel,
  type DesktopGatewaySource,
} from '../shared/desktopGateway';
import { buildDesktopCloudRuntimeLinkPlan } from '../shared/providerRuntimeLinkPlanner';
import { type DesktopRuntimeConnectionTarget } from "../shared/runtimeConnectionTarget";
import {
  desktopEntryKindSupportsDirectRuntimeOperations,
  desktopCloudEnvironmentOpenRoute,
} from '../shared/environmentManagementPrinciples';
import {
  desktopRuntimeOperationLabel,
  type DesktopRuntimeOperation,
  type DesktopRuntimeOperationMethod,
  type DesktopRuntimeOperationPlan,
} from '../shared/desktopRuntimeOperations';
import {
  desktopRuntimeMaintenanceIsStaleLock,
  desktopRuntimeMaintenanceRequiresRestart,
  desktopRuntimeMaintenanceRequiresUpdate,
} from '../shared/desktopRuntimeHealth';
import {
  environmentLibrarySearchText,
  type EnvironmentLibraryDisplayGroup,
} from './environmentLibraryProjection';

export type DesktopWelcomeShellViewModel = Readonly<{
  shell_title: 'Redeven Desktop';
  surface_title: string;
  connect_heading: 'Connect Environment';
  primary_action_label: 'Open Environment';
  settings_save_key: string;
}>;

/** Preview and registration use the same suggestion. Never include URL paths or credentials. */
export function suggestConnectionLabel(state: Readonly<{
  connection_kind: 'external_local_ui' | 'ssh_environment' | 'local_container_runtime' | 'ssh_container_runtime';
  label: string;
  external_local_ui_url?: string;
  ssh_destination?: string;
  container_label?: string;
  container_ref?: string;
  container_id?: string;
}> | null): string | null {
  if (!state) return null;
  switch (state.connection_kind) {
    case 'ssh_environment':
      return state.ssh_destination?.trim() || null;
    case 'local_container_runtime':
    case 'ssh_container_runtime':
      return state.container_label?.trim() || state.container_ref?.trim() || state.container_id?.trim() || null;
    case 'external_local_ui': {
      const url = URL.parse(state.external_local_ui_url ?? '');
      if (!url || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
      return url.host;
    }
  }
}

export type EnvironmentCenterTab = 'environments' | 'control_planes' | 'gateways';
export type EnvironmentCardTone = 'neutral' | 'primary' | 'success' | 'warning';
export type EnvironmentLibraryLayoutDensity = 'compact';

export type EnvironmentLibraryLayoutModel = Readonly<{
  visible_card_count: number;
  layout_reference_count: number;
  density: EnvironmentLibraryLayoutDensity;
  column_count: number;
}>;

export type EnvironmentCardMetaItem = Readonly<{
  label: string;
  value: string;
  monospace?: boolean;
}>;

export type EnvironmentCardFactActionModel = Readonly<
  | {
      kind: 'focus_cloud_source';
      source_id: string;
      label: string;
      aria_label: string;
    }
>;

export type EnvironmentCardFactModel = Readonly<{
  id: string;
  label: string;
  label_key?: DesktopTranslationKey;
  value: string;
  value_key?: DesktopTranslationKey;
  checked_at_unix_ms?: number;
  value_tone: 'default' | 'placeholder';
  action?: EnvironmentCardFactActionModel;
  label_icon?: string;
  leading_icon?: string;
  endpoints?: readonly EnvironmentCardEndpointModel[];
  copy_value?: true;
}>;

export type EnvironmentCardEndpointModel = DesktopConnectionRow;

const DOCKER_ICON = 'data:image/svg+xml;base64,PHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU+RG9ja2VyPC90aXRsZT48cGF0aCBkPSJNMTMuOTgzIDExLjA3OGgyLjExOWEuMTg2LjE4NiAwIDAwLjE4Ni0uMTg1VjkuMDA2YS4xODYuMTg2IDAgMDAtLjE4Ni0uMTg2aC0yLjExOWEuMTg1LjE4NSAwIDAwLS4xODUuMTg1djEuODg4YzAgLjEwMi4wODMuMTg1LjE4NS4xODVtLTIuOTU0LTUuNDNoMi4xMThhLjE4Ni4xODYgMCAwMC4xODYtLjE4NlYzLjU3NGEuMTg2LjE4NiAwIDAwLS4xODYtLjE4NWgtMi4xMThhLjE4NS4xODUgMCAwMC0uMTg1LjE4NXYxLjg4OGMwIC4xMDIuMDgyLjE4NS4xODUuMTg1bTAgMi43MTZoMi4xMThhLjE4Ny4xODcgMCAwMC4xODYtLjE4NlY2LjI5YS4xODYuMTg2IDAgMDAtLjE4Ni0uMTg1aC0yLjExOGEuMTg1LjE4NSAwIDAwLS4xODUuMTg1djEuODg3YzAgLjEwMi4wODIuMTg1LjE4NS4xODZtLTIuOTMgMGgyLjEyYS4xODYuMTg2IDAgMDAuMTg0LS4xODZWNi4yOWEuMTg1LjE4NSAwIDAwLS4xODUtLjE4NUg4LjFhLjE4NS4xODUgMCAwMC0uMTg1LjE4NXYxLjg4N2MwIC4xMDIuMDgzLjE4NS4xODUuMTg2bS0yLjk2NCAwaDIuMTE5YS4xODYuMTg2IDAgMDAuMTg1LS4xODZWNi4yOWEuMTg1LjE4NSAwIDAwLS4xODUtLjE4NUg1LjEzNmEuMTg2LjE4NiAwIDAwLS4xODYuMTg1djEuODg3YzAgLjEwMi4wODQuMTg1LjE4Ni4xODZtNS44OTMgMi43MTVoMi4xMThhLjE4Ni4xODYgMCAwMC4xODYtLjE4NVY5LjAwNmEuMTg2LjE4NiAwIDAwLS4xODYtLjE4NmgtMi4xMThhLjE4NS4xODUgMCAwMC0uMTg1LjE4NXYxLjg4OGMwIC4xMDIuMDgyLjE4NS4xODUuMTg1bS0yLjkzIDBoMi4xMmEuMTg1LjE4NSAwIDAwLjE4NC0uMTg1VjkuMDA2YS4xODUuMTg1IDAgMDAtLjE4NC0uMTg2aC0yLjEyYS4xODUuMTg1IDAgMDAtLjE4NC4xODV2MS44ODhjMCAuMTAyLjA4My4xODUuMTg1LjE4NW0tMi45NjQgMGgyLjExOWEuMTg1LjE4NSAwIDAwLjE4NS0uMTg1VjkuMDA2YS4xODUuMTg1IDAgMDAtLjE4NC0uMTg2aC0yLjEyYS4xODYuMTg2IDAgMDAtLjE4Ni4xODZ2MS44ODdjMCAuMTAyLjA4NC4xODUuMTg2LjE4NW0tMi45MiAwaDIuMTJhLjE4NS4xODUgMCAwMC4xODQtLjE4NVY5LjAwNmEuMTg1LjE4NSAwIDAwLS4xODQtLjE4NmgtMi4xMmEuMTg1LjE4NSAwIDAwLS4xODQuMTg1djEuODg4YzAgLjEwMi4wODIuMTg1LjE4NS4xODVNMjMuNzYzIDkuODljLS4wNjUtLjA1MS0uNjcyLS41MS0xLjk1NC0uNTEtLjMzOC4wMDEtLjY3Ni4wMy0xLjAxLjA4Ny0uMjQ4LTEuNy0xLjY1My0yLjUzLTEuNzE2LTIuNTY2bC0uMzQ0LS4xOTktLjIyNi4zMjdjLS4yODQuNDM4LS40OS45MjItLjYxMiAxLjQzLS4yMy45Ny0uMDkgMS44ODIuNDAzIDIuNjYxLS41OTUuMzMyLTEuNTUuNDEzLTEuNzQ0LjQySC43NTFhLjc1MS43NTEgMCAwMC0uNzUuNzQ4IDExLjM3NiAxMS4zNzYgMCAwMC42OTIgNC4wNjJjLjU0NSAxLjQyOCAxLjM1NSAyLjQ4IDIuNDEgMy4xMjQgMS4xOC43MjMgMy4xIDEuMTM3IDUuMjc1IDEuMTM3Ljk4My4wMDMgMS45NjMtLjA4NiAyLjkzLS4yNjZhMTIuMjQ4IDEyLjI0OCAwIDAwMy44MjMtMS4zODljLjk4LS41NjcgMS44Ni0xLjI4OCAyLjYxLTIuMTM2IDEuMjUyLTEuNDE4IDEuOTk4LTIuOTk3IDIuNTUzLTQuNGguMjIxYzEuMzcyIDAgMi4yMTUtLjU0OSAyLjY4LTEuMDA5LjMwOS0uMjkzLjU1LS42NS43MDctMS4wNDZsLjA5OC0uMjg4WiIvPjwvc3ZnPg==';

const PODMAN_ICON = 'data:image/svg+xml;base64,PHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU+UG9kbWFuPC90aXRsZT48cGF0aCBkPSJNMTcuMi4yNzVMNi43NS4zMDhhLjI1OS4yNTkgMCAwIDAtLjIwMy4wOThMLjA1NiA4LjYwMmEuMjU5LjI1OSAwIDAgMC0uMDUuMjE5bDIuMzU2IDEwLjE5NGEuMjYuMjYgMCAwIDAgLjE0LjE3NGw5LjQzIDQuNTExYS4yNTguMjU4IDAgMCAwIC4yMjQtLjAwMmw5LjQwMS00LjU2NmEuMjU5LjI1OSAwIDAgMCAuMTQxLS4xNzVMMjMuOTkzIDguNzVhLjI1OC4yNTggMCAwIDAtLjA1MS0uMjJMMTcuNDAzLjM3NEEuMjU5LjI1OSAwIDAgMCAxNy4yLjI3NXptLS4xMjMuNTE3bDYuMzg1IDcuOTY2LTIuMjQyIDkuOTY0LTkuMTc3IDQuNDU3LTkuMjA1LTQuNDAyTC41NCA4LjgyNyA2Ljg3NS44MjR6TTExLjQ2IDIuODU3Yy0uOTMzIDAtMS44NC4xLTIuNDI2LjMzMmgtLjAwMmMtMS41NTQuNTY5LTIuNzI1IDIuMTA1LTMuMDc0IDMuOTUydi4wMDRjLS4zMDkgMS40NjMtLjM5MiAyLjcwMy0uNTU2IDMuODI0LS4wNy40ODEtLjE1OS45NC0uMjgzIDEuMzg3LS42MjguNDk3LTEuMDc5IDEuMjYzLTEuMjQ0IDIuMTM4di4wMDRjLS4xMTYuNTQ3LS4xODEgMS4wNC0uMjM3IDEuNWgtLjY0NHYuNTE4aDguODkxYy0uMDYxLjQ2NC0uMTIyLjk5Ni0uMTgxIDEuNDJINy41OTZ2LjUxN2g3LjkzOWMtLjI0Mi0uMDc4LS40ODYtLjIxOC0uNzU2LS41MDJoLS42OTdsLS44NS40ODgtLjIzMi0uMzk2LjE2Mi0uMDkyaC0xLjA2OWMuMTEzLS43NzYuMTctMS42MDEuMzczLTIuNTY0di0uMDA0Yy4yMi0xLjE2NC45Ni0yLjExMiAxLjg5NS0yLjQ1M2wuMDA0LS4wMDJoLjAwMmMuMzE4LS4xMjcuOTI4LS4yMDUgMS41NDMtLjIwNS42MTMgMCAxLjI0NC4wNzUgMS42MjIuMjA3LjkzNS4zNDEgMS42NzYgMS4yOSAxLjg5NSAyLjQ1M3YuMDA0Yy4yMDQuOTYzLjI2IDEuNzg4LjM3MyAyLjU2NGgtLjc0MmwuMTYyLjA5Mi0uMjMzLjM5Ni0uODUtLjQ4OGgtLjc1Yy0uMjE5LjI1LS40NzQuNDEyLS43NDcuNTAyaDQuMzAydi0uNTE4aC0uODQyYy0uMTAzLS43NDMtLjE4MS0xLjY3LS4zODItMi42MjN2LS4wMDJhNC4xNCA0LjE0IDAgMCAwLS4yNjQtLjg2M2gxLjg2M3YtLjUxN2gtMi4xM2EzLjQ4OCAzLjQ4OCAwIDAgMC0uOC0uOTA2aDEuOHYtLjUxOEgxNy45NWE4Ljg2MiA4Ljg2MiAwIDAgMS0uMTkzLS43NzVoMS40ODR2LS41MThoLTEuNTc2Yy0uMDEzLS4wODEtLjAyNy0uMTYxLS4wMzktLjI0NC0uMTY0LTEuMTItLjI0Ni0yLjM2LS41NTUtMy44MjR2LS4wMDRjLS4zNDgtMS44NDgtMS41Mi0zLjM4My0zLjA3NS0zLjk1MmwtLjAwMi0uMDAyaC0uMDAyYy0uNjUtLjIyNy0xLjU5Ni0uMzMtMi41MzEtLjMzem0wIC4zODZjLjkwNCAwIDEuODMzLjExIDIuNDA0LjMwOWguMDAyYzEuNC41MTQgMi41IDEuOTM0IDIuODI2IDMuNjY2di4wMDNjLjMwMyAxLjQzNi4zODUgMi42Ni41NTIgMy44MDUuMDc2LjUxNS4xNzMgMS4wMTMuMzE1IDEuNTA1LS40NDktLjEzNS0xLjA1LS4xOTctMS42NDgtLjE5Ny0uMTIgMC0uMjM2LjAwMy0uMzUyLjAwOGwtMS44NjMtMS44NjVhMi4xNyAyLjE3IDAgMCAwIC4xMS0uMjQ2bDIuMTMgMS4yMy4xMy0uMjI0LTIuMTg1LTEuMjYyYy4wMTYtLjA2OS4wMjctLjE0LjAzNi0uMjFsMi4zMDIuNjE2LjA2OC0uMjQ4LTIuMzU0LS42M2MtLjAyLTEuMTUzLTEuMDA4LTIuMDc4LTIuMjA4LTIuMDc4LTEuMjA1IDAtMi4xOTYuOTMxLTIuMjA2IDIuMDkxbC0yLjMwMy42MTcuMDY2LjI1IDIuMjUyLS42MDVjLjAxLjA3Ni4wMjQuMTUxLjA0MS4yMjRMNy40MzYgMTEuMjRsLjEyOS4yMjIgMi4wODctMS4yMDdjLjAzNC4wODkuMDc0LjE3Ni4xMi4yNThsLTEuMjY2IDEuMjY2YTYuOTU5IDYuOTU5IDAgMCAwLTEuMDQ1LS4wNzVjLS42MDMgMC0xLjE4Ni4wNjQtMS41NzguMjJhMi42NjggMi42NjggMCAwIDAtLjI4NS4xMjRjLjA3Ni0uMzM1LjEzNy0uNjc1LjE4Ny0xLjAyMS4xNjgtMS4xNDQuMjQ4LTIuMzcuNTUxLTMuODA1bC4wMDItLjAwMXYtLjAwMmMuMzI2LTEuNzMzIDEuNDI2LTMuMTUzIDIuODI4LTMuNjY2aC4wMDJsLjAwNC0uMDAyYy40ODgtLjE5NCAxLjM4MS0uMzA3IDIuMjg3LS4zMDd6TTguNDczIDUuMTk0YTEuMjk1IDEuMjk1IDAgMCAwLS45NjUuNTAybC0uMTE3LjE1My4zMDYuMjM2LjEyLS4xNTJhLjkyMy45MjMgMCAwIDEgLjY3My0uMzUyLjkyLjkyIDAgMCAxIC42Ny4yNjJsLjEzOS4xMzQuMjcxLS4yNzUtLjEzNi0uMTM3YTEuMjkzIDEuMjkzIDAgMCAwLS45NjEtLjM3em02LjM5IDBhMS4yODkgMS4yODkgMCAwIDAtLjk2LjM3MWwtLjEzOC4xMzcuMjc0LjI3NS4xMzYtLjEzNGEuOTIzLjkyMyAwIDAgMSAuNjcyLS4yNjIuOTIzLjkyMyAwIDAgMSAuNjc0LjM1MmwuMTE5LjE1Mi4zMDctLjIzNi0uMTItLjE1M2MtLjIzLS4zLS41ODctLjQ4Ni0uOTY0LS41MDJ6TTguNTMgNi43MDhjLS42NDIgMC0xLjE2NC41MzgtMS4xNjQgMS4xOSAwIC42NS41MjIgMS4xODcgMS4xNjQgMS4xODcuNjQzIDAgMS4xNjQtLjUzNiAxLjE2NC0xLjE4OCAwLS42NTEtLjUyMS0xLjE5LTEuMTY0LTEuMTl6bTYuMjczIDBjLS42NDMgMC0xLjE2Mi41MzgtMS4xNjIgMS4xOSAwIC42NS41MiAxLjE4NyAxLjE2MiAxLjE4Ny42NDMgMCAxLjE2NC0uNTM2IDEuMTY0LTEuMTg4IDAtLjY1MS0uNTIxLTEuMTktMS4xNjQtMS4xOXptLTYuMjczLjM4N2MuNDI4IDAgLjc3Ni4zNTUuNzc2LjgwMiAwIC40NDctLjM0OC44LS43NzYuOGEuNzg1Ljc4NSAwIDAgMS0uNzc1LS44YzAtLjAzNS4wMDItLjA3LjAwNi0uMTAzLjA3LjE5MS4yNDguMzE4LjQ0NS4zMThhLjQ4Ny40ODcgMCAwIDAgLjQ3Ny0uNDk2LjQ5LjQ5IDAgMCAwLS4zODMtLjQ4Ni43NTkuNzU5IDAgMCAxIC4yMy0uMDM1em02LjI3MyAwYy40MjggMCAuNzc3LjM1NS43NzcuODAyIDAgLjQ0Ny0uMzQ5LjgtLjc3Ny44YS43ODUuNzg1IDAgMCAxLS43Ny0uOWMuMDcyLjE5LjI0OC4zMTUuNDQ0LjMxNWEuNDg2LjQ4NiAwIDAgMCAuNDc5LS40OTYuNDkxLjQ5MSAwIDAgMC0uMzgzLS40ODQuNzU1Ljc1NSAwIDAgMSAuMjMtLjAzN3ptLTMuMDguNzE2YzEuMDEyIDAgMS44MTkuNzc1IDEuODE5IDEuNzIzIDAgLjk0Ny0uODA3IDEuNzIyLTEuODE5IDEuNzIycy0xLjgyLS43NzUtMS44Mi0xLjcyMmMwLS45NDguODA4LTEuNzIzIDEuODItMS43MjN6bS0uMDAyLjUyOGMtLjE0MiAwLS4yNTguMDQzLS4zNTUuMDc2YS44MDQuODA0IDAgMCAxLS4yMzIuMDU0Yy0uMTA3IDAtLjIuMDQ3LS4yNjguMTI3YS41NjguNTY4IDAgMCAwLS4xMDQuMjA3Yy0uMDQuMTM0LS4wNjIuMjY4LS4wOC4zMTVhLjI3Ni4yNzYgMCAwIDAgLjAzMi4yNWMuMDMzLjA1Ni4wNzEuMS4xMTcuMTQ2LjA5LjA5Mi4yMDYuMTgzLjMyMi4yNjguMTIuMDg4LjIzNy4xNjYuMzI2LjIyNGwtLjAwOC4wOWMtLjA0My4wMzYtLjE0LjEwMi0uMzI0LjE3OGEuNTMzLjUzMyAwIDAgMS0uMjk5LjAyNS40My40MyAwIDAgMS0uMjM2LS4xNzJjLjAxNS0uMTM4LjA0NC0uMjkzLjA2OC0uNDQ5bC0uMzc2LS4wOTVjLS4wNS4yMzgtLjA2Ny40My0uMDk0LjY0bC4wMzcuMDU5Yy4xNDMuMjI0LjMxOC4zNDQuNTA2LjM5MmEuOTA4LjkwOCAwIDAgMCAuNTItLjAzMyAxLjU3IDEuNTcgMCAwIDAgLjQ0NC0uMjQyYy4wODguMDY3LjI0NC4xNzQuNDQ2LjI0MmEuOTA4LjkwOCAwIDAgMCAuNTIuMDMzLjg2OC44NjggMCAwIDAgLjUwNy0uMzkybC4wMzctLjA1OWE2LjI5MiA2LjI5MiAwIDAgMC0uMDk2LS42MzdsLS4zNzcuMDkyYy4wMzIuMTQ4LjA1MS4zMi4wNy40NTFhLjQzNC40MzQgMCAwIDEtLjIzNy4xNy41MzMuNTMzIDAgMCAxLS4zLS4wMjVjLS4xNzgtLjA2OC0uMjcyLS4xNC0uMzI1LS4xNzhsLS4wMDYtLjA4NGMuMDktLjA1OC4yMDktLjEzNy4zMzYtLjIzLjExNS0uMDg1LjIzMS0uMTc2LjMyMi0uMjY4YS43Mi43MiAwIDAgMCAuMTE3LS4xNDYuMjczLjI3MyAwIDAgMCAuMDMxLS4yNWMtLjAxOC0uMDQ3LS4wMzktLjE4MS0uMDgtLjMxNWEuNTY0LjU2NCAwIDAgMC0uMTAzLS4yMDcuMzQzLjM0MyAwIDAgMC0uMjY4LS4xMjcuODE1LjgxNSAwIDAgMS0uMjM0LS4wNTRjLS4wOTctLjAzMy0uMjEyLS4wNzYtLjM1NC0uMDc2em0uMDAyLjM4NmMuMDU3IDAgLjEzNC4wMjQuMjMuMDU3LjA5LjAzLjIwOC4wNy4zMzcuMDc2LjA0LjEwMi4wNi4yMzcuMDkuMzM4YS4zNjEuMzYxIDAgMCAxLS4wNDEuMDQ1IDIuNjYgMi42NiAwIDAgMS0uMjc2LjIyOGMtLjE2NS4xMjItLjI3MS4xODgtLjM0Mi4yMzNhNS4yODcgNS4yODcgMCAwIDEtLjM0LS4yMzMgMi41NTcgMi41NTcgMCAwIDEtLjI3NS0uMjI4LjM0LjM0IDAgMCAxLS4wNC0uMDQ3Yy4wMzUtLjExOS4wNDYtLjIzNC4wODktLjM0LjA4LjAxMi4yNDYtLjA0Mi4zMzYtLjA3MmEuODM3LjgzNyAwIDAgMSAuMjMyLS4wNTd6bS0zLjIzNC42MWEuNjM1LjYzNSAwIDAgMC0uNjExLjUxN2wxLjA4NC0uMjg5YS42MTQuNjE0IDAgMCAwLS40NzMtLjIyOHptNi4zMzYgMGEuNjEuNjEgMCAwIDAtLjQzNi4xODdjLjM1Mi4wOTYuNjkuMTg0IDEuMDMzLjI3NWEuNjMyLjYzMiAwIDAgMC0uNTk3LS40NjJ6bS0uNjIzLjYwN2MtLjAwNy4wMzUtLjAwMi4wNy0uMDAyLjEwM2wuOTIxLjUzMmEuNjQ4LjY0OCAwIDAgMCAuMjc2LS4zMTNsLTEuMTk1LS4zMjJ6bS01LjA4Ni4wNWwtMS4xOC4zMTVjLjA3OC4xNS4yMDcuMjY0LjM2Mi4zMTZsLjc5Ny0uNDZjLjAxOC0uMDU5LjAxNS0uMTIuMDIxLS4xN3ptNC40NDEuNzE0bDEuNjU2IDEuNjU4YTQuMTkgNC4xOSAwIDAgMC0uODI2LjE0NmwtLjk1LTEuNjQ3YTIuNTEgMi41MSAwIDAgMCAuMTItLjE1N3ptLTMuNjQ2LjAzYy4wNC4wNTUuMDgzLjExOC4xMjkuMTY5bC0uNjU4IDEuMTM0YTIuNjU2IDIuNjU2IDAgMCAwLS4yNzYtLjExOWwtLjAwMi0uMDAyYTMuMyAzLjMgMCAwIDAtLjI5Mi0uMDgyem0zLjMzOC4zMTdsLjg5MiAxLjU0N2MtLjYyMy4yNTEtMS4xNDkuNzI1LTEuNTIzIDEuMzNoLTEuNjUyYy0uMjYyLS43NS0uNzQxLTEuMzgtMS4zNTgtMS43NjRsLjYyMy0xLjA4MmMuMzk0LjM0Ny45MTkuNTU5IDEuNDkyLjU1OWEyLjI1IDIuMjUgMCAwIDAgMS41MjYtLjU5ek03LjQ2IDEyLjA5Yy41NzQgMCAxLjE2Ny4wNzMgMS41MTguMTk1Ljg2Ny4zMTkgMS41NTUgMS4yMDMgMS43NiAyLjI4NWwuMDAxLjAwMnYuMDAyYy4xMDkuNTEzLjE3My45OC4yMjcgMS40MjRIOS44NmEuMzg2LjM4NiAwIDAgMC0uNDk0IDBIOS4xMWExLjM1MSAxLjM1MSAwIDAgMC0uMDc4LS40MTguNzk5Ljc5OSAwIDAgMCAuNTY5LjIzOGMuNDUgMCAuODE0LS4zNzUuODE0LS44MjhhLjgyNC44MjQgMCAwIDAtLjgxNC0uODI4LjgyMi44MjIgMCAwIDAtLjc5MSAxLjAxNiAxLjQ5NSAxLjQ5NSAwIDAgMC0xLjE4LS41NTljLS43OTggMC0xLjQ2LjYxMS0xLjQ4IDEuMzhoLS4zNDJhLjM4Ni4zODYgMCAwIDAtLjQ5NCAwSDQuMDI4Yy4wNTQtLjQ0NS4xMTYtLjkxMi4yMjQtMS40MjVsLjAwMi0uMDAydi0uMDAyYy4yMDUtMS4wODQuODk0LTEuOTcgMS43NjQtMi4yODdoLjAwMmwuMDA0LS4wMDJjLjI5NS0uMTE3Ljg2My0uMTkxIDEuNDM3LS4xOXptLTEuOTEgMS4xMDVhLjg5OC44OTggMCAwIDAtLjY3LjM0OGwtLjExOS4xNTQuMzA3LjIzNy4xMTktLjE1NWEuNTI1LjUyNSAwIDAgMSAuMzc5LS4xOTcuNTIuNTIgMCAwIDEgLjM3Ny4xNDdsLjEzOC4xMzYuMjcyLS4yNzUtLjEzNy0uMTM3YS44OTUuODk1IDAgMCAwLS42NjYtLjI1OHptNC4wOTQgMGEuOS45IDAgMCAwLS42NjguMjU4bC0uMTM3LjEzNy4yNzMuMjc1LjEzNy0uMTM2YS41MjIuNTIyIDAgMCAxIC4zNzctLjE0Ny41MjUuNTI1IDAgMCAxIC4zNzkuMTk3bC4xMTkuMTU1LjMwNy0uMjM3LS4xMi0uMTU0YS44OTQuODk0IDAgMCAwLS42NjctLjM0OHptNC4yMjIuNzM1YS45NDcuOTQ3IDAgMCAwLS43MDcuMzY1bC0uMTE3LjE1NC4zMDYuMjM3LjEyLS4xNTVhLjU2OC41NjggMCAwIDEgLjQxMy0uMjEzLjU3MS41NzEgMCAwIDEgLjQxNC4xNTlsLjE0LjEzNi4yNy0uMjc1LS4xMzgtLjEzN2EuOTQyLjk0MiAwIDAgMC0uNzAxLS4yNzF6bTQuMzc0IDBhLjk0Mi45NDIgMCAwIDAtLjcuMjcxbC0uMTQuMTM3LjI3Mi4yNzUuMTM5LS4xMzZhLjU3MS41NzEgMCAwIDEgLjQxNC0uMTU5LjU2OC41NjggMCAwIDEgLjQxNC4yMTNsLjExOS4xNTUuMzA2LS4yMzctLjExNy0uMTU0YS45NDcuOTQ3IDAgMCAwLS43MDctLjM2NXptLTEyLjY1LjIzMmEuODI0LjgyNCAwIDAgMC0uODE1LjgyOGMwIC40NTMuMzY1LjgyOC44MTQuODI4LjQ1IDAgLjgxNS0uMzc1LjgxNS0uODI4YS44MjQuODI0IDAgMCAwLS44MTUtLjgyOHptNS41MTguMjg1aDEuMjQyYTQuMTM3IDQuMTM3IDAgMCAwLS4yNjMuODY0di4wMDJjLS4wNS4yMzctLjA5Mi40NjQtLjEyNy42ODVoLS42MDJhMTYuNzcgMTYuNzcgMCAwIDAtLjIzNi0xLjVsLS4wMDItLjAwMmMtLjAwMy0uMDE2LS4wMDktLjAzMi0uMDEyLS4wNDl6bS01LjUxOS4xMDJhLjQzLjQzIDAgMCAxIC40MjYuNDQxLjQzLjQzIDAgMCAxLS40MjYuNDQyYy0uMjIgMC0uNC0uMTcxLS40MjItLjM5N2EuMjk4LjI5OCAwIDAgMCAuMjE1LjA5Mi4zMS4zMSAwIDAgMCAuMzA1LS4zMTYuMzE3LjMxNyAwIDAgMC0uMTI5LS4yNThjLjAxLS4wMDEuMDItLjAwNC4wMzEtLjAwNHptNC4wMTQgMGMuMjM1IDAgLjQyNy4xOTMuNDI3LjQ0MWEuNDMzLjQzMyAwIDAgMS0uNDI3LjQ0Mi40MjcuNDI3IDAgMCAxLS40MjItLjQwNS4zLjMgMCAwIDAgLjI1Ni4xNDUuMzEuMzEgMCAwIDAgLjMwNC0uMzE3LjMxNC4zMTQgMCAwIDAtLjIwNy0uMjk4Yy4wMjMtLjAwNC4wNDUtLjAwOC4wNjktLjAwOHptNC4zMDQuNDE0YS44NjUuODY1IDAgMCAwLS44NTYuODdjMCAuNDc4LjM4Mi44NzQuODU2Ljg3NGEuODY4Ljg2OCAwIDAgMCAuODU3LS44NzMuODY3Ljg2NyAwIDAgMC0uODU3LS44NzF6bTQuMjkyIDBhLjg2Ny44NjcgMCAwIDAtLjgxNCAxLjE0IDEuNTk3IDEuNTk3IDAgMCAwLTEuMjk1LS42NTJjLS44NDYgMC0xLjU0Ni42NS0xLjU2OCAxLjQ2M2wtMS41MjUuNDA4LjA2Ni4yNDggMS40NzctLjM5NGMuMDA0LjAyOC4wMDkuMDYuMDE1LjA4N2wtMS40MTguODE3LjEzMS4yMjIgMS4zNjctLjc4OWMuMjM1LjU1Mi44MDEuOTQgMS40NTUuOTQuNjYgMCAxLjIzMy0uMzk3IDEuNDYzLS45NTdsMS4zOTguODA2LjEzLS4yMjItMS40NS0uODM2Yy4wMDUtLjAyNS4wMDgtLjA1My4wMTItLjA3OGwxLjUxMS40MDQuMDY3LS4yNDgtMS41NjMtLjQxOGExLjQzOCAxLjQzOCAwIDAgMC0uMTA3LS41Yy4xNTcuMTg2LjM5LjMwMy42NDguMzAzYS44NjcuODY3IDAgMCAwIC44NTYtLjg3My44NjUuODY1IDAgMCAwLS44NTYtLjg3MXptLTEwLjU2Ny4wNDNjLjU5OCAwIDEuMDcxLjQ0NCAxLjA5Mi45OTJoLS40MWMuMDA3LS4wMS4wMTYtLjAyLjAyMy0uMDMzYS4yNC4yNCAwIDAgMCAuMDI1LS4yMmMtLjAwNS0uMDE2LS4wMjEtLjEwMi0uMDUtLjE5NmEuNDE2LjQxNiAwIDAgMC0uMDc4LS4xNTYuMjgyLjI4MiAwIDAgMC0uMjI1LS4xMDguNDk5LjQ5OSAwIDAgMS0uMTI5LS4wMzFjLS4wNjItLjAyMS0uMTQyLS4wNS0uMjQ4LS4wNS0uMTA2IDAtLjE4OC4wMjktLjI1LjA1YS40OS40OSAwIDAgMS0uMTI3LjAzMS4yOS4yOSAwIDAgMC0uMjI1LjEwOC40MjQuNDI0IDAgMCAwLS4wOC4xNTZjLS4wMjkuMDk0LS4wNDMuMTgtLjA0OC4xOTVhLjI0Mi4yNDIgMCAwIDAgLjAyMy4yMmMuMDA4LjAxNC4wMTcuMDIzLjAyNS4wMzRoLS40MWMuMDItLjU0OC40OTQtLjk5MiAxLjA5Mi0uOTkyem02LjI3NS4zNDRjLjI1OSAwIC40Ny4yMTEuNDcuNDg0YS40NzcuNDc3IDAgMCAxLS40Ny40ODYuNDcyLjQ3MiAwIDAgMS0uNDY3LS40NTMuMzIyLjMyMiAwIDAgMCAuMjQ2LjExNWMuMTggMCAuMzI2LS4xNS4zMjYtLjMzOGEuMzQuMzQgMCAwIDAtLjE1Ni0uMjg5Yy4wMTctLjAwMi4wMzMtLjAwNS4wNS0uMDA1em00LjI5MiAwYy4yNiAwIC40NjkuMjExLjQ2OS40ODQgMCAuMjcyLS4yMS40ODYtLjQ2OS40ODZhLjQ3Ny40NzcgMCAwIDEtLjQ3LS40ODZjMC0uMDE2LjAwMi0uMDMxLjAwNC0uMDQ3YS4zMy4zMyAwIDAgMCAuMzEyLjI0Yy4xOCAwIC4zMjYtLjE1LjMyNi0uMzM4YS4zMzguMzM4IDAgMCAwLS4yNTYtLjMzMi40NzUuNDc1IDAgMCAxIC4wODQtLjAwN3ptLTEwLjU2Ny4yNGMuMDIxIDAgLjA2My4wMS4xMjUuMDMxLjA4Ni4wMy4xMTcuMDM5LjE4Ni4wNDkuMDEyLjA0MS4wMjIuMDg4LjAzMy4xMjlhMS40NzUgMS40NzUgMCAwIDEtLjE2OC4xMzhjLS4wMzguMDI4LS4wNjQuMDQ1LS4wODguMDYxaC0uMTc2Yy0uMDI0LS4wMTYtLjA1Mi0uMDMzLS4wOS0uMDZhMS42MDIgMS42MDIgMCAwIDEtLjE2OC0uMTRsLjAzNC0uMTI4Yy4xMDctLjAxNC4xNDYtLjA0LjE4NS0uMDQ5YS41MDQuNTA0IDAgMCAxIC4xMjctLjAzMXptOC40NTguMjVjLjY2MSAwIDEuMTg0LjUwMiAxLjE4NCAxLjExMyAwIC4xNTYtLjAzNS4zMDQtLjA5Ni40NGwtLjAwMi0uMDI0LS4wMjItLjE1NmEyLjQ0MyAyLjQ0MyAwIDAgMC0uMDQtLjI0bC0uMzc3LjA5My4wNDQuMjc0YS4yNC4yNCAwIDAgMS0uMTE1LjA3NC4yOTkuMjk5IDAgMCAxLS4xNjgtLjAxNGMtLjA4Ny0uMDMtLjEzMi0uMDYzLS4xOC0uMDk0LjA1Ny0uMDM3LjEzLS4wODQuMTk4LS4xMzQuMDgtLjA2LjE2LS4xMjMuMjI2LS4xOWEuNTQyLjU0MiAwIDAgMCAuMDkyLS4xMTEuMjQ1LjI0NSAwIDAgMCAuMDI2LS4yMjVjLS4wMDgtLjAxOS0uMDIyLS4xMTItLjA1My0uMjFhLjQ0NC40NDQgMCAwIDAtLjA4NC0uMTYzLjI4Ni4yODYgMCAwIDAtLjIzLS4xMDcuNTY2LjU2NiAwIDAgMS0uMTQtLjAzN2MtLjA2NS0uMDIyLS4xNTItLjA1NS0uMjYzLS4wNTUtLjExIDAtLjE5NS4wMzItLjI2Mi4wNTVhLjU3NS41NzUgMCAwIDEtLjE0LjAzNy4yOTQuMjk0IDAgMCAwLS4yMy4xMDcuNDM2LjQzNiAwIDAgMC0uMDgzLjE2MmMtLjAzLjEtLjA0NS4xOTItLjA1Mi4yMTFhLjI0Ni4yNDYgMCAwIDAgLjAyNS4yMjUuNTM0LjUzNCAwIDAgMCAuMDkuMTExYy4wNjYuMDY3LjE0Ni4xMy4yMjYuMTkuMDY4LjA1LjEzOC4wOTUuMTk0LjEzMmEuNTcuNTcgMCAwIDEtLjE4LjA5Ni4zMDUuMzA1IDAgMCAxLS4xNy4wMTQuMjM3LjIzNyAwIDAgMS0uMTExLS4wNzZjLjAwOC0uMDkuMDI2LS4xNzcuMDQtLjI3MmwtLjM3Ni0uMDk0Yy0uMDMyLjE0Ni0uMDQ1LjI4Ni0uMDYzLjQwOWExLjA1MiAxLjA1MiAwIDAgMS0uMDktLjQyOGMwLS42MTEuNTIxLTEuMTEzIDEuMTgyLTEuMTEzem0wIC42MjNjLjAyNiAwIC4wNzQuMDEuMTQuMDMzLjA2Ni4wMjUuMTY5LjA1Mi4yMDYuMDU1bC4wMzUuMTU2Yy0uMDQuMDQtLjExMi4xLS4xODQuMTUyLS4wOTUuMDctLjE0LjA5NS0uMTk3LjEzMS0uMDU2LS4wMzYtLjEtLjA2MS0uMTk1LS4xM2ExLjIzNiAxLjIzNiAwIDAgMS0uMTg0LS4xNTdsLjAzNS0uMTUyYTEuMDQgMS4wNCAwIDAgMCAuMjA2LS4wNTUuNTIzLjUyMyAwIDAgMSAuMTM4LS4wMzN6bS0yLjIyLjM1M2EuNDMuNDMgMCAwIDAtLjM4NS4yNzJsLjY1Ni0uMTc2YS40MTYuNDE2IDAgMCAwLS4yNzEtLjA5NnptNC4zMzMgMGEuNDE0LjQxNCAwIDAgMC0uMjIuMDdsLjYwMy4xNmEuNDI2LjQyNiAwIDAgMC0uMzgzLS4yM3ptLTQuMDU0LjU2N2wtLjYwNy4xNjJhLjQzNi40MzYgMCAwIDAgLjEyNS4xMTN6bTMuOTI1LjAwMmwuNDA3LjIzNGEuNDQzLjQ0MyAwIDAgMCAuMDg3LS4xMDJ6bS0xLjk4Ni4yMzRjLjA2Ny4wNDcuMTY1LjEwOC4yODUuMTQ4YS42OC42OCAwIDAgMCAuMzg5LjAyNC41Ny41NyAwIDAgMCAuMjMyLS4xMjEgMS4yMDEgMS4yMDEgMCAwIDEtLjkwNC4zOTRjLS4zNTYgMC0uNjctLjE0NS0uODg1LS4zNzVhLjU4LjU4IDAgMCAwIC4yMDcuMTAyYy4xNDQuMDM2LjI4LjAxNC4zOTEtLjAyNC4xMi0uMDQuMjE4LS4xLjI4NS0uMTQ4em0tOS41MjQgMS42MXYuNTE3aDYuMjE0di0uNTE4em0zLjYxOSAxLjI5MnYuNTE3SDE1LjN2LS41MTd6Ii8+PC9zdmc+';

const CONTAINER_ENGINE_ICON: Record<string, string> = {
  docker: DOCKER_ICON,
  podman: PODMAN_ICON,
};

const ICON_RUNS_ON = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxyZWN0IHg9IjIiIHk9IjIuNSIgd2lkdGg9IjEyIiBoZWlnaHQ9IjgiIHJ4PSIxIi8+PHBhdGggZD0iTTUuNSAxMi41aDUiLz48cGF0aCBkPSJNOCAxMC41djIiLz48L3N2Zz4K';

const ICON_CONTAINER = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik04IDJMMiA1djZsNiAzIDYtM1Y1TDggMnoiLz48cGF0aCBkPSJNMiA1bDYgMyA2LTMiLz48cGF0aCBkPSJNOCA4djYiLz48L3N2Zz4K';

const ICON_VERSION = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0yIDN2NC41bDYgNkwxMi41IDkgNy41IDNIMnoiLz48Y2lyY2xlIGN4PSI1IiBjeT0iNSIgcj0iLjkiLz48L3N2Zz4K';

const ICON_PROVIDER = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik01IDEySDMuNUEyLjggMi44IDAgMDEzLjUgNi41Yy4yLTEuNiAxLjctMyAzLjUtM2EzLjQgMy40IDAgMDEzLjIgMi4yIDIuMyAyLjMgMCAwMTEuMyA0LjNIOSIvPjwvc3ZnPgo=';

const ICON_ENV_ID = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxjaXJjbGUgY3g9IjUuNSIgY3k9IjUuNSIgcj0iMi44Ii8+PHBhdGggZD0iTTcuNSA3LjVMMTIuNSAxMi41Ii8+PHBhdGggZD0iTTEwIDEwbDIuNSAyLjUiLz48L3N2Zz4K';

export const ICON_ENDPOINTS = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxjaXJjbGUgY3g9IjIuNSIgY3k9IjEwLjUiIHI9IjEuOCIvPjxjaXJjbGUgY3g9IjEzLjUiIGN5PSIxMC41IiByPSIxLjgiLz48Y2lyY2xlIGN4PSI4IiBjeT0iMi41IiByPSIxLjgiLz48cGF0aCBkPSJNNCA5bDMtNSIvPjxwYXRoIGQ9Ik0xMiA5TDkgNCIvPjwvc3ZnPgo=';

export const FACT_LABEL_ICONS: Record<string, string> = {
  'RUNS ON': ICON_RUNS_ON,
  CONTAINER: ICON_CONTAINER,
  VERSION: ICON_VERSION,
  'CONTROL PLANE': ICON_PROVIDER,
  SOURCE: ICON_PROVIDER,
  REMOTE: ICON_ENDPOINTS,
  'ENV ID': ICON_ENV_ID,
};

export type EnvironmentCardModel = Readonly<{
  kind_label: 'Local' | 'Redeven Cloud' | 'Gateway' | 'Redeven URL' | 'SSH Host' | 'WSL';
  status_label: string;
  status_tone: EnvironmentCardTone;
  runtime_started_label: string;
  target_primary: string;
  target_secondary: string;
  target_primary_monospace: boolean;
  target_secondary_monospace: boolean;
  meta: readonly EnvironmentCardMetaItem[];
}>;

export type EnvironmentRuntimeDisplayState =
  | 'window_open'
  | 'window_opening'
  | 'ready_to_open'
  | 'running'
  | 'checking'
  | 'not_checked'
  | 'blocked'
  | 'sync_required'
  | 'offline'
  | 'removed';

export type EnvironmentSummaryBucket =
  | 'windows'
  | 'ready'
  | 'running'
  | 'attention';

export type EnvironmentDisplayStateModel = Readonly<{
  state: EnvironmentRuntimeDisplayState;
  summary_bucket: EnvironmentSummaryBucket | null;
  status_label: string;
  status_tone: EnvironmentCardTone;
  runtime_started_label: string;
}>;

export type EnvironmentLibrarySummaryModel = Readonly<{
  scope: 'visible';
  environment_count: number;
  window_count: number;
  ready_count: number;
  running_count: number;
  attention_count: number;
}>;

export type EnvironmentActionIntent =
  | 'open'
  | 'open_with_preflight'
  | 'focus'
  | 'opening'
  | 'initialize_and_open'
  | 'start_and_open'
  | 'request_open_access'
  | 'resolve_gateway'
  | 'connect_cloud_runtime'
  | 'disconnect_cloud_runtime'
  | 'start_runtime'
  | 'stop_runtime'
  | 'restart_runtime'
  | 'update_runtime'
  | 'update_desktop'
  | 'refresh_runtime'
  | 'reinstall_target'
  | 'pair_gateway'
  | 'unavailable';

export type EnvironmentActionModel = Readonly<{
  access_route_id?: string;
  intent: EnvironmentActionIntent;
  label: string;
  label_key?: DesktopTranslationKey;
  enabled: boolean;
  variant: 'default' | 'outline';
  continue_open_after_completion?: boolean;
  route?: DesktopLocalEnvironmentStateRoute;
  cloud_origin?: string;
  cloud_id?: string;
  connection_id?: string;
  runtime_operation?: DesktopRuntimeOperation;
  runtime_operation_method?: DesktopRuntimeOperationMethod;
  disabled_reason?: string;
  reinstall_mode?: 'wipe_data' | 'preserve_data';
  operation_key?: string;
  preflight_id?: string;
}>;

export type EnvironmentActionMenuItemModel = Readonly<{
  id: string;
  label: string;
  label_key?: DesktopTranslationKey;
  action: EnvironmentActionModel;
}>;

export type EnvironmentActionOverlayTone = 'neutral' | 'warning';

export type EnvironmentGuidanceActionModel = Readonly<{
  label: string;
  emphasis: 'primary' | 'secondary';
  action: EnvironmentActionModel;
}>;

export type EnvironmentPrimaryActionOverlayModel =
  | Readonly<{
      kind: 'tooltip';
      tone: EnvironmentActionOverlayTone;
      message: string;
    }>
  | Readonly<{
      kind: 'popover';
      tone: EnvironmentActionOverlayTone;
      eyebrow: string;
      title: string;
      detail: string;
      actions: readonly EnvironmentGuidanceActionModel[];
  }>;

export type EnvironmentOpenFlow = 'direct' | 'preflight' | 'initialize' | 'start' | 'request_access';

export type EnvironmentActionPresentation = Readonly<{
  kind: 'split_button';
  primary_action: EnvironmentActionModel;
  primary_action_overlay?: EnvironmentPrimaryActionOverlayModel;
  menu_button_label: string;
  menu_actions: readonly EnvironmentActionMenuItemModel[];
}>;

export type ProviderBackedEnvironmentActionModel = Readonly<{
  status_label: string;
  status_tone: EnvironmentCardTone;
  action_presentation: EnvironmentActionPresentation;
}>;

type RuntimeUpdatePresentation = Readonly<{
  status_label: string;
  required_title: string;
}>;

export type ControlPlaneStatusModel = Readonly<{
  label_key: DesktopTranslationKey;
  tone: EnvironmentCardTone;
  detail_key: DesktopTranslationKey;
  recovery_action: 'refresh' | 'sign_in';
}>;

export const ENVIRONMENT_GRID_MIN_COLUMN_REM = 16.25;
export const ENVIRONMENT_GRID_GAP_REM = 0.75;
export const ENVIRONMENT_GRID_MAX_COLUMNS = 5;
export const LOCAL_ENVIRONMENT_LIBRARY_FILTER = '__local__';
export const PROVIDER_ENVIRONMENT_LIBRARY_FILTER = '__provider__';
export const GATEWAY_ENVIRONMENT_LIBRARY_FILTER = '__gateway__';
export const URL_ENVIRONMENT_LIBRARY_FILTER = '__url__';
export const SSH_ENVIRONMENT_LIBRARY_FILTER = '__ssh__';
export const RUNTIME_TARGET_ENVIRONMENT_LIBRARY_FILTER_PREFIX = '__runtime_target__:';

export const GATEWAY_SOURCE_FILTER_PREFIX = '__gateway_source__:';

export function capabilityUnavailableMessage(label: string): string {
  return `Connect to an Environment first to open ${label}.`;
}

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function formatRuntimeStartedRelativeTimestamp(unixMS: number): string {
  if (!Number.isFinite(unixMS) || unixMS <= 0) {
    return 'Unknown';
  }
  const diff = Math.max(0, Date.now() - unixMS);
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return 'Just now';
}

function environmentRuntimeStartedLabel(environment: DesktopEnvironmentEntry): string {
  if (environment.kind === 'gateway_environment') {
    const gatewayLabel = compact(environment.gateway_label) || 'Gateway';
    if (environment.gateway_member?.state === 'active' && environment.gateway_member.connected) {
      return `Gateway available:${gatewayLabel}`;
    }
    return 'Gateway access-only';
  }
  const startedAtUnixMS = Number(environment.runtime_started_at_unix_ms);
  if (!Number.isInteger(startedAtUnixMS) || startedAtUnixMS <= 0) {
    const health = environment.runtime_health;
    if (health.status === 'online') return 'Start time unavailable';
    const stopped = health.offline_reason_code === 'not_started'
      || health.offline_reason_code === 'container_not_running';
    const unverified = health.freshness === 'unknown'
      || health.freshness === 'checking'
      || health.freshness === 'failed';
    return stopped && !unverified ? 'Not running' : 'Unknown';
  }
  return `Started ${formatRuntimeStartedRelativeTimestamp(startedAtUnixMS)}`;
}

function looksLikeAbsoluteURL(value: string): boolean {
  return value.startsWith('http://') || value.startsWith('https://');
}

function shouldUseMonospaceEndpoint(value: string): boolean {
  const clean = compact(value);
  if (clean === '') {
    return false;
  }
  return looksLikeAbsoluteURL(clean) || clean.includes(':') || clean.includes('/');
}

function normalizePositiveInteger(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

function normalizePositivePixelValue(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, value);
}

export function buildEnvironmentLibraryLayoutModel(args: Readonly<{
  visible_card_count: number;
  layout_reference_count: number;
  container_width_px: number;
  root_font_size_px?: number;
}>): EnvironmentLibraryLayoutModel {
  const visibleCardCount = normalizePositiveInteger(args.visible_card_count);
  const layoutReferenceCount = normalizePositiveInteger(args.layout_reference_count);
  const density: EnvironmentLibraryLayoutDensity = 'compact';

  if (layoutReferenceCount <= 0) {
    return {
      visible_card_count: visibleCardCount,
      layout_reference_count: 0,
      density,
      column_count: 1,
    };
  }

  const containerWidthPx = normalizePositivePixelValue(args.container_width_px);
  if (containerWidthPx <= 0) {
    return {
      visible_card_count: visibleCardCount,
      layout_reference_count: layoutReferenceCount,
      density,
      column_count: 1,
    };
  }

  const rootFontSizePx = normalizePositivePixelValue(args.root_font_size_px ?? 16) || 16;
  const minColumnWidthPx = ENVIRONMENT_GRID_MIN_COLUMN_REM * rootFontSizePx;
  const gapPx = ENVIRONMENT_GRID_GAP_REM * rootFontSizePx;
  const fitColumnCount = Math.floor((containerWidthPx + gapPx) / (minColumnWidthPx + gapPx));

  return {
    visible_card_count: visibleCardCount,
    layout_reference_count: layoutReferenceCount,
    density,
    column_count: Math.max(1, Math.min(ENVIRONMENT_GRID_MAX_COLUMNS, layoutReferenceCount, fitColumnCount)),
  };
}

export function surfaceTitle(surface: DesktopLauncherSurface): string {
  if (surface === 'environment_settings') {
    return 'Environment Settings';
  }
  if (surface === 'flower') {
    return 'Flower';
  }
  return 'Connect Environment';
}

export function shellStatus(snapshot: DesktopWelcomeSnapshot, i18n?: DesktopI18n): Readonly<{
  tone: 'connected' | 'disconnected' | 'connecting' | 'error';
  label: string;
}> {
  if (snapshot.issue) {
    return {
      tone: 'error',
      label: i18n && snapshot.issue.title_key ? i18n.t(snapshot.issue.title_key) : snapshot.issue.title,
    };
  }
  if (snapshot.open_windows.length > 0) {
    return {
      tone: 'connected',
      label: i18n
        ? (snapshot.open_windows.length === 1
          ? i18n.t('launcher.oneEnvironmentWindowOpen')
          : i18n.t('launcher.environmentWindowsOpen', { count: snapshot.open_windows.length }))
        : (snapshot.open_windows.length === 1 ? '1 environment window open' : `${snapshot.open_windows.length} environment windows open`),
    };
  }
  return {
    tone: 'disconnected',
    label: i18n ? i18n.t('launcher.noEnvironmentWindowsOpen') : 'No environment windows open',
  };
}

export function buildDesktopWelcomeShellViewModel(
  snapshot: DesktopWelcomeSnapshot,
  visibleSurface: DesktopLauncherSurface = snapshot.surface,
): DesktopWelcomeShellViewModel {
  return {
    shell_title: 'Redeven Desktop',
    surface_title: surfaceTitle(visibleSurface),
    connect_heading: 'Connect Environment',
    primary_action_label: 'Open Environment',
    settings_save_key: 'settings.saveEnvironmentSettings',
  };
}

export function isRemoteEnvironmentEntry(environment: DesktopEnvironmentEntry): boolean {
  return environment.kind === 'provider_environment'
    || environment.kind === 'gateway_environment'
    || environment.kind === 'external_local_ui'
    || environment.kind === 'ssh_environment';
}

export function environmentKindLabel(environment: DesktopEnvironmentEntry): EnvironmentCardModel['kind_label'] {
  switch (environment.kind) {
    case 'wsl_environment':
      return 'WSL';
    case 'ssh_environment':
      return 'SSH Host';
    case 'provider_environment':
      return 'Redeven Cloud';
    case 'gateway_environment':
      return 'Gateway';
    case 'local_environment':
      return 'Local';
    case 'external_local_ui':
      return 'Redeven URL';
    default:
      return 'Local';
  }
}

export function environmentSourceLabel(environment: DesktopEnvironmentEntry): string {
  const explicitSource = compact(environment.environment_source?.label);
  if (explicitSource) {
    switch (environment.environment_source?.kind) {
      case 'provider':
        return `Redeven Cloud: ${explicitSource}`;
      case 'gateway':
        return `Gateway: ${explicitSource}`;
      case 'local':
        return explicitSource;
      default:
        break;
    }
  }
  switch (environment.category) {
    case 'local':
      return 'Local Environment';
    case 'provider':
      return 'Redeven Cloud';
    case 'gateway':
      return `Gateway: ${compact(environment.gateway_label) || 'Gateway'}`;
    case 'saved':
      return 'Saved';
    default:
      return 'Local Environment';
  }
}

function gatewayFactLabel(environment: DesktopEnvironmentEntry): string {
  return (environment.environment_source?.kind === 'gateway'
    ? compact(environment.environment_source.label)
    : '')
    || compact(environment.gateway_label)
    || 'Gateway';
}

function normalizeIPAddressHost(value: string): string {
  return value.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1');
}

function isLoopbackIPAddressHost(value: string): boolean {
  const host = normalizeIPAddressHost(value);
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function isPrivateIPv4Host(value: string): boolean {
  const host = normalizeIPAddressHost(value);
  const segments = host.split('.');
  if (segments.length !== 4 || segments.some((segment) => segment === '')) {
    return false;
  }
  const octets = segments.map((segment) => Number(segment));
  if (octets.some((segment) => !Number.isInteger(segment) || segment < 0 || segment > 255)) {
    return false;
  }
  if (octets[0] === 10) {
    return true;
  }
  if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) {
    return true;
  }
  if (octets[0] === 192 && octets[1] === 168) {
    return true;
  }
  return octets[0] === 169 && octets[1] === 254;
}

function isLocalIPv6Host(value: string): boolean {
  const host = normalizeIPAddressHost(value);
  return /^fc/i.test(host) || /^fd/i.test(host) || /^fe[89ab]/i.test(host);
}

function externalLocalUINetworkLabel(environment: DesktopEnvironmentEntry): string {
  const targetURL = compact(environment.local_ui_url) || compact(environment.secondary_text);
  if (targetURL === '') {
    return 'Unknown host';
  }
  try {
    const parsed = new URL(targetURL);
    const host = parsed.hostname;
    if (isLoopbackIPAddressHost(host)) {
      return 'This device';
    }
    if (isPrivateIPv4Host(host) || isLocalIPv6Host(host)) {
      return 'LAN host';
    }
    return 'Remote host';
  } catch {
    return 'Unknown host';
  }
}

function buildEnvironmentCardFact(
  label: string,
  value: string,
  opts?: {
    action?: EnvironmentCardFactActionModel;
    leading_icon?: string;
    endpoints?: readonly EnvironmentCardEndpointModel[];
    copy_value?: true;
  },
): EnvironmentCardFactModel {
  return {
    id: label,
    label,
    value,
    value_tone: 'default',
    ...(FACT_LABEL_ICONS[label] ? { label_icon: FACT_LABEL_ICONS[label] } : {}),
    ...(opts?.action ? { action: opts.action } : {}),
    ...(opts?.leading_icon ? { leading_icon: opts.leading_icon } : {}),
    ...(opts?.endpoints ? { endpoints: opts.endpoints } : {}),
    ...(opts?.copy_value ? { copy_value: true as const } : {}),
  };
}

function buildPlaceholderEnvironmentCardFact(
  label: string,
  value = 'None',
): EnvironmentCardFactModel {
  return {
    id: label,
    label,
    value,
    value_tone: 'placeholder',
    ...(FACT_LABEL_ICONS[label] ? { label_icon: FACT_LABEL_ICONS[label] } : {}),
  };
}

const ENVIRONMENT_CARD_FACT_ORDER = [
  'RUNS ON',
  'CONTAINER',
  'VERSION',
  'CONTROL PLANE',
  'ENV ID',
] as const;

function orderEnvironmentCardFacts(
  facts: readonly EnvironmentCardFactModel[],
): readonly EnvironmentCardFactModel[] {
  return [...facts].sort((left, right) => (
    ENVIRONMENT_CARD_FACT_ORDER.indexOf(left.label as (typeof ENVIRONMENT_CARD_FACT_ORDER)[number])
    - ENVIRONMENT_CARD_FACT_ORDER.indexOf(right.label as (typeof ENVIRONMENT_CARD_FACT_ORDER)[number])
  ));
}

export function environmentControlPlaneLabel(environment: DesktopEnvironmentEntry): string {
  if (environment.kind === 'provider_environment'
    || environment.runtime_connection_target?.cloud_origin_supported === true) {
    return 'Redeven Cloud';
  }
  return compact(environment.control_plane_label) || compact(environment.cloud_origin);
}

export function runtimeHasUnsupportedLegacyControlPlaneLink(
  environment: DesktopEnvironmentEntry,
): boolean {
  const target = environment.runtime_connection_target;
  return Boolean(
    target
    && target.provider_connection_state !== 'unlinked'
    && compact(target.cloud_origin) !== ''
    && target.cloud_origin_supported === false,
  );
}

function environmentRunsOnLabel(environment: DesktopEnvironmentEntry): string {
  if (environment.kind === 'local_environment') {
    return 'This device';
  }
  if (environment.kind === 'provider_environment') {
    return 'Redeven Cloud remote';
  }
  if (environment.kind === 'gateway_environment') {
    return compact(environment.gateway_member?.metadata.hostname)
      || compact(environment.gateway_label)
      || 'Gateway';
  }
  if (environment.kind === 'ssh_environment') {
    return environment.secondary_text || 'Unknown';
  }
  return externalLocalUINetworkLabel(environment);
}

function environmentRuntimeService(environment: DesktopEnvironmentEntry): RuntimeServiceSnapshot | undefined {
  if (environment.runtime_service) {
    return environment.runtime_service;
  }
  if (environment.kind === 'local_environment') {
    return environment.local_environment_runtime_service;
  }
  return undefined;
}

function environmentOpenOperationAvailable(environment: DesktopEnvironmentEntry): boolean {
  return environment.runtime_operations.open.availability === 'available';
}

function environmentOpenPreflightAvailable(environment: DesktopEnvironmentEntry): boolean {
  if (environment.window_state !== 'closed' || environment.runtime_health.freshness === 'fresh') {
    return false;
  }
  if (environment.kind === 'provider_environment') {
    return false;
  }
  return true;
}

function environmentRuntimeMaintenance(environment: DesktopEnvironmentEntry) {
  return environment.runtime_maintenance;
}

function runtimeServiceVersionLabel(snapshot: RuntimeServiceSnapshot | undefined): string {
  return compact(snapshot?.runtime_version) || 'UNKNOWN';
}

function runtimeVersionFact(environment: DesktopEnvironmentEntry): EnvironmentCardFactModel {
  const snapshot = environmentRuntimeService(environment);
  const version = runtimeServiceVersionLabel(snapshot);
  return version === 'UNKNOWN'
    ? buildPlaceholderEnvironmentCardFact('VERSION', version)
    : buildEnvironmentCardFact('VERSION', version);
}

function runtimePlacementFacts(environment: DesktopEnvironmentEntry): readonly EnvironmentCardFactModel[] {
  const placement = environment.managed_runtime_placement;
  if (placement?.kind !== 'container_process') {
    return [];
  }
  const engine = placement.container_engine === 'podman' ? 'podman' : 'docker';
  return [
    buildEnvironmentCardFact('CONTAINER', placement.container_label || placement.container_id, {
      leading_icon: CONTAINER_ENGINE_ICON[engine],
      copy_value: true,
    }),
  ];
}

function providerRemoteOpenLooksAvailable(environment: DesktopEnvironmentEntry): boolean {
  if (environment.kind !== 'provider_environment' || providerPrimaryRoute(environment) !== 'remote_desktop') {
    return false;
  }
  return environment.remote_route_state === 'ready';
}

function providerRemoteLooksOffline(environment: DesktopEnvironmentEntry): boolean {
  if (environment.kind !== 'provider_environment' || providerPrimaryRoute(environment) !== 'remote_desktop') {
    return false;
  }
  return environment.remote_route_state === 'offline';
}

function providerEnvironmentIDFact(environment: DesktopEnvironmentEntry): EnvironmentCardFactModel {
  const envID = compact(environment.env_public_id) || 'UNKNOWN';
  return envID === 'UNKNOWN'
    ? buildPlaceholderEnvironmentCardFact('ENV ID', envID)
    : buildEnvironmentCardFact('ENV ID', envID, { copy_value: true });
}

function legacyControlPlaneFact(environment: DesktopEnvironmentEntry): EnvironmentCardFactModel | null {
  if (runtimeHasUnsupportedLegacyControlPlaneLink(environment)) {
    return buildEnvironmentCardFact('CONTROL PLANE', 'Unsupported legacy control-plane link');
  }
  return null;
}

export function buildEnvironmentCardFactsModel(environment: DesktopEnvironmentEntry): readonly EnvironmentCardFactModel[] {
  const facts = baseEnvironmentCardFactsModel(environment);
  const target = environment.runtime_connection_target;
  if (target?.cloud_link_state !== 'linked') return facts;
  const state = target.provider_connection_state;
  const valueKey: DesktopTranslationKey = state === 'authorization_required'
    ? target.cloud_link_binding?.last_error_code === 'CONTROL_CREDENTIALS_EXPIRED' ? 'providerRecovery.expired' : 'providerRecovery.needsAuthorization'
    : state === 'connected' ? 'providerRecovery.connected'
    : state === 'connecting' ? 'providerRecovery.connecting'
    : state === 'retrying' ? 'providerRecovery.retrying'
    : state === 'disabled' ? 'providerRecovery.disabled'
    : state === 'unknown' ? 'providerRecovery.unknown' : 'providerRecovery.attention';
  return [...facts, { id: 'cloud-connection', label: 'Redeven Cloud', value: state, value_key: valueKey, value_tone: 'default' }];
}

function baseEnvironmentCardFactsModel(
  environment: DesktopEnvironmentEntry,
): readonly EnvironmentCardFactModel[] {
  const endpoints = buildEnvironmentCardEndpointsModel(environment);
  const runsOnOpts = endpoints.length > 0 ? { endpoints } : undefined;

  if (environment.kind === 'local_environment') {
    const provider = legacyControlPlaneFact(environment);
    return orderEnvironmentCardFacts([
      buildEnvironmentCardFact('RUNS ON', environmentRunsOnLabel(environment), runsOnOpts),
      ...runtimePlacementFacts(environment),
      runtimeVersionFact(environment),
      ...(provider ? [provider] : []),
    ]);
  }

  if (environment.kind === 'provider_environment') return cloudEnvironmentFacts(environment);

  if (environment.kind === 'gateway_environment') {
    const result = environment.gateway_access_result;
    const resultKey: DesktopTranslationKey = !result ? 'gatewayAccess.targetNotChecked'
      : result.status === 'ready' ? 'gatewayAccess.accessReady'
      : result.status === 'member_removed' ? 'gatewayAccess.memberRemoved'
      : result.status === 'runtime_authentication_required' ? 'gatewayAccess.runtimeAuthentication'
      : result.status === 'gateway_unavailable' ? 'gatewayAccess.unavailable' : 'gatewayAccess.targetUnavailable';
    return orderEnvironmentCardFacts([
      buildEnvironmentCardFact('RUNS ON', environmentRunsOnLabel(environment), runsOnOpts),
      buildEnvironmentCardFact('GATEWAY', gatewayFactLabel(environment)),
      { id: 'gateway-trust', label: 'Trust', label_key: 'environmentCenter.gatewayPanelFactTrust', value: '', value_tone: 'default',
        value_key: environment.gateway_trust_state === 'paired' ? 'environmentCenter.gatewayPanelTrustPaired'
          : environment.gateway_trust_state === 'trust_changed' ? 'environmentCenter.gatewayPanelTrustReviewRequired'
          : environment.gateway_trust_state === 'revoked' ? 'environmentCenter.gatewayPanelTrustRevoked' : 'environmentCenter.gatewayPanelTrustNotPaired' },
      { id: 'gateway-catalog', label: 'Gateway catalog', label_key: 'environmentCenter.gatewayPanelFactGatewayCatalog', value: '', value_tone: 'default',
        value_key: environment.gateway_sync_state === 'ready' ? 'gatewayAccess.catalogAvailable'
          : environment.gateway_sync_state === 'catalog_failed' ? 'environmentStatus.syncFailed' : 'environmentStatus.notChecked' },
      { id: 'access-check', label: 'Last access check',
        label_key: 'gatewayAccess.lastCheck',
        checked_at_unix_ms: result?.checked_at_unix_ms, value: '', value_key: resultKey, value_tone: 'default' },
      compact(environment.gateway_env_id) !== ''
        ? buildEnvironmentCardFact('ENV ID', environment.gateway_env_id ?? '', { copy_value: true })
        : buildPlaceholderEnvironmentCardFact('ENV ID', 'UNKNOWN'),
    ]);
  }

  if (environment.kind === 'ssh_environment') {
    return orderEnvironmentCardFacts([
      buildEnvironmentCardFact('RUNS ON', environmentRunsOnLabel(environment), runsOnOpts),
      ...runtimePlacementFacts(environment),
      runtimeVersionFact(environment),
    ]);
  }

  return orderEnvironmentCardFacts([
    buildEnvironmentCardFact('RUNS ON', environmentRunsOnLabel(environment), runsOnOpts),
    ...runtimePlacementFacts(environment),
    runtimeVersionFact(environment),
  ]);
}

function cloudEnvironmentFacts(
  environment: DesktopEnvironmentEntry,
): readonly EnvironmentCardFactModel[] {
  return [
    buildEnvironmentCardFact('SOURCE', environment.control_plane_label || environment.cloud_origin || 'UNKNOWN', {
      ...(environment.cloud_origin && environment.cloud_id ? { action: {
        kind: 'focus_cloud_source', source_id: desktopControlPlaneKey(environment.cloud_origin, environment.cloud_id),
        label: `Show ${environment.control_plane_label || environment.cloud_origin}`,
        aria_label: `Show ${environment.control_plane_label || environment.cloud_origin}`,
      } as const } : {}),
    }),
    providerEnvironmentIDFact(environment),
    buildEnvironmentCardFact('REMOTE', compact(environment.remote_environment_url) || 'UNKNOWN', {
      endpoints: buildEnvironmentCardEndpointsModel(environment),
    }),
  ];
}

export function buildEnvironmentCardEndpointsModel(
  environment: DesktopEnvironmentEntry,
): readonly EnvironmentCardEndpointModel[] {
  if (environment.kind === 'local_environment' || environment.registration_ref?.kind === 'runtime_target') {
    const host = environment.managed_runtime_host_access;
    const placement = environment.managed_runtime_placement;
    if (!host || !placement) {
      throw new Error('Managed Environment connection context is missing.');
    }
    return buildRuntimeConnectionRows({
      context: { host_access: host, placement },
      urls: reportedRuntimeURLs(environment),
      health: environment.runtime_health,
    });
  }
  if (environment.kind === 'provider_environment') {
    return connectionAddressRows([environment.remote_environment_url ?? '']);
  }
  if (environment.kind === 'gateway_environment') {
    return [{
      id: 'gateway', kind: 'connection', label_key: 'environmentConnection.gateway',
      value: [environment.gateway_label, environment.gateway_endpoint_label].filter(Boolean).join(' · '),
      copyable: false,
    }];
  }
  if (environment.kind === 'external_local_ui') {
    return connectionAddressRows([environment.local_ui_url]);
  }
  return [];
}

function runtimeUpdatePresentation(): RuntimeUpdatePresentation {
  return {
    status_label: 'RUNTIME NEEDS UPDATE',
    required_title: 'Runtime update required',
  };
}

function environmentRuntimeDisplayState(environment: DesktopEnvironmentEntry): EnvironmentRuntimeDisplayState {
  if (environment.reinstall_required === true) {
    return 'blocked';
  }
  // Cloud health and authorization remain visible even when an existing window can be focused.
  if (environment.kind === 'provider_environment') {
    if (environment.control_plane_sync_state === 'auth_required') return 'sync_required';
    if (!providerRemoteOpenLooksAvailable(environment)) {
      if (providerRemoteLooksOffline(environment)) return 'offline';
      return environment.remote_route_state === 'removed' ? 'removed' : 'sync_required';
    }
  }
  if (environment.window_state === 'open') {
    return 'window_open';
  }
  if (environment.window_state === 'opening') {
    return 'window_opening';
  }
  if (environment.kind === 'gateway_environment') {
    if (environment.gateway_status === 'online' && environment.runtime_operations.open.availability === 'available') {
      return 'ready_to_open';
    }
    if (environment.gateway_member?.state === 'removed') {
      return 'removed';
    }
    return 'sync_required';
  }
  if (environment.kind === 'provider_environment') return 'ready_to_open';
  if (environment.runtime_health.freshness === 'checking') {
    return 'checking';
  }
  if (environment.runtime_health.freshness === 'unknown') {
    return 'not_checked';
  }
  if (environment.runtime_health.freshness === 'failed') {
    return 'blocked';
  }
  const maintenance = environmentRuntimeMaintenance(environment);
  if (maintenance) {
    if (desktopRuntimeMaintenanceIsStaleLock(maintenance)) {
      return 'offline';
    }
    if (desktopRuntimeMaintenanceRequiresUpdate(maintenance) && environmentOpenOperationAvailable(environment)) {
      return 'ready_to_open';
    }
    return 'blocked';
  }
  if (environment.runtime_health.status !== 'online') {
    return 'offline';
  }
  if (
    environmentOpenOperationAvailable(environment)
    || environment.managed_runtime_open_connection_required === true
    || runtimeServiceIsOpenable(environmentRuntimeService(environment))
  ) {
    return 'ready_to_open';
  }
  const snapshot = environmentRuntimeService(environment);
  if (snapshot?.open_readiness?.state === 'blocked' && !runtimeServiceAllowsOpenAttempt(snapshot)) {
    return 'blocked';
  }
  return 'running';
}

function environmentSummaryBucket(
  state: EnvironmentRuntimeDisplayState,
): EnvironmentSummaryBucket | null {
  switch (state) {
    case 'window_open':
      return 'windows';
    case 'ready_to_open':
      return 'ready';
    case 'running':
      return 'running';
    case 'blocked':
    case 'sync_required':
    case 'offline':
    case 'removed':
      return 'attention';
    case 'window_opening':
    case 'checking':
    case 'not_checked':
      return null;
  }
}

function providerSyncStatusLabel(environment: DesktopEnvironmentEntry): string {
  switch (environment.remote_route_state) {
    case 'auth_required':
      return 'RECONNECT REQUIRED';
    case 'provider_unreachable':
      return 'SYNC FAILED';
    case 'provider_invalid':
      return 'INVALID PROVIDER';
    default:
      return 'REFRESH NEEDED';
  }
}

function environmentDisplayStatusLabel(
  environment: DesktopEnvironmentEntry,
  state: EnvironmentRuntimeDisplayState,
): string {
  if (environment.reinstall_required === true) {
    return 'REINSTALL REQUIRED';
  }
  switch (state) {
    case 'window_open':
      return 'Open';
    case 'window_opening':
      return 'OPENING';
    case 'ready_to_open':
      return environment.kind === 'gateway_environment' ? 'CATALOG AVAILABLE' : 'READY';
    case 'running':
      return 'RUNTIME PREPARING';
    case 'checking':
      return 'CHECKING';
    case 'not_checked':
      return 'NOT CHECKED';
    case 'removed':
      return 'REMOVED';
    case 'sync_required':
      if (environment.kind === 'gateway_environment') {
        if (environment.gateway_status === 'pairing_required') {
          return 'PAIRING REQUIRED';
        }
        if (environment.gateway_status === 'trust_changed') {
          return 'TRUST CHANGED';
        }
        if (environment.gateway_status === 'needs_setup') {
          return 'SETUP REQUIRED';
        }
        return 'RESOLVE GATEWAY';
      }
      return environment.kind === 'provider_environment' && environment.control_plane_sync_state === 'auth_required'
        ? 'RECONNECT REQUIRED'
        : providerSyncStatusLabel(environment);
    case 'offline':
      if (environment.kind === 'gateway_environment') {
        return 'GATEWAY OFFLINE';
      }
      if (environment.kind === 'provider_environment' && providerRemoteLooksOffline(environment)) {
        return 'REMOTE OFFLINE';
      }
      if (environment.runtime_health.offline_reason_code === 'auth_required') {
        return 'MANUAL AUTH REQUIRED';
      }
      if (environment.runtime_health.offline_reason_code === 'unverified') {
        return 'UNVERIFIED';
      }
      if (environment.runtime_health.offline_reason_code === 'container_engine_unavailable') {
        return 'SETUP REQUIRED';
      }
      return 'RUNTIME OFFLINE';
    case 'blocked': {
      if (environment.runtime_health.freshness === 'failed') {
        return 'CHECK FAILED';
      }
      const maintenance = environmentRuntimeMaintenance(environment);
      if (maintenance) {
        return desktopRuntimeMaintenanceRequiresRestart(maintenance)
          ? 'RESTART REQUIRED'
          : runtimeUpdatePresentation().status_label;
      }
      const snapshot = environmentRuntimeService(environment);
      return snapshot?.open_readiness?.state === 'blocked' && runtimeServiceNeedsRuntimeUpdate(snapshot)
        ? runtimeUpdatePresentation().status_label
        : 'RUNTIME BLOCKED';
    }
  }
}

function environmentDisplayStatusTone(state: EnvironmentRuntimeDisplayState): EnvironmentCardTone {
  switch (state) {
    case 'window_open':
    case 'ready_to_open':
      return 'success';
    case 'window_opening':
    case 'checking':
    case 'running':
      return 'primary';
    case 'not_checked':
      return 'neutral';
    case 'blocked':
    case 'sync_required':
    case 'offline':
    case 'removed':
      return 'warning';
  }
}

export function buildEnvironmentDisplayStateModel(
  environment: DesktopEnvironmentEntry,
): EnvironmentDisplayStateModel {
  const state = environmentRuntimeDisplayState(environment);
  return {
    state,
    summary_bucket: environmentSummaryBucket(state),
    status_label: environmentDisplayStatusLabel(environment, state),
    status_tone: environmentDisplayStatusTone(state),
    runtime_started_label: environmentRuntimeStartedLabel(environment),
  };
}

export function buildEnvironmentLibrarySummaryModel(
  snapshot: DesktopWelcomeSnapshot,
  groups: readonly EnvironmentLibraryDisplayGroup[],
): EnvironmentLibrarySummaryModel {
  const visibleEnvironmentIDs = new Set(groups.flatMap(group => group.attachment_ids));
  const summary: {
    ready_count: number;
    running_count: number;
    attention_count: number;
  } = {
    ready_count: 0,
    running_count: 0,
    attention_count: 0,
  };

  for (const group of groups) {
    if (group.primary_entry.runtime_health.status === 'online') summary.running_count += 1;
    const states = group.member_entries.map(buildEnvironmentDisplayStateModel);
    if (states.some(state => state.summary_bucket === 'ready')) summary.ready_count += 1;
    if (states.some(state => state.summary_bucket === 'attention')) summary.attention_count += 1;
  }

  return {
    scope: 'visible',
    environment_count: groups.length,
    window_count: snapshot.open_windows.filter((window) => visibleEnvironmentIDs.has(window.environment_id)).length,
    ready_count: summary.ready_count,
    running_count: summary.running_count,
    attention_count: summary.attention_count,
  };
}

function primaryWindowAction(environment: DesktopEnvironmentEntry): EnvironmentActionModel {
  if (environment.window_state === 'open') {
    return {
      intent: 'focus',
      label: 'Open',
      enabled: true,
      variant: 'default',
    };
  }
  if (environment.window_state === 'opening') {
    return {
      intent: 'opening',
      label: 'Open',
      enabled: false,
      variant: 'default',
    };
  }
  if (environment.kind === 'gateway_environment') {
    if (desktopGatewayNeedsResolution(environment.gateway_status ?? 'unknown')) {
      return {
        intent: 'resolve_gateway',
        label: 'Open',
        enabled: true,
        variant: 'default',
      };
    }
    const openPlan = environment.runtime_operations.open;
    if (openPlan.availability === 'available') {
      return {
        intent: 'open',
        label: openPlan.label || 'Open',
        enabled: true,
        variant: 'default',
        runtime_operation: openPlan.operation,
        runtime_operation_method: openPlan.method,
      };
    }
    return {
      intent: 'open',
      label: 'Open',
      enabled: true,
      variant: 'default',
      runtime_operation: openPlan.operation,
      runtime_operation_method: openPlan.method,
      disabled_reason: openPlan.message,
    };
  }
  const primaryRoute = environment.kind === 'provider_environment' ? providerPrimaryRoute(environment) : '';
  const openFlow = environmentOpenFlow(environment);
  return {
    intent: openFlow === 'preflight' ? 'open_with_preflight' : 'open',
    label: 'Open',
    enabled: true,
    variant: 'default',
    ...(environment.kind === 'provider_environment'
      ? { route: desktopCloudEnvironmentOpenRoute() }
      : primaryRoute
      ? { route: primaryRoute }
      : {}),
  };
}

function resolveEnvironmentOpenFlow(
  environment: DesktopEnvironmentEntry,
  allowUncheckedPreflight: boolean,
): EnvironmentOpenFlow {
  if (environment.window_state === 'open' || environment.kind === 'external_local_ui') {
    return 'direct';
  }
  if (environment.kind === 'provider_environment' && environment.control_plane_sync_state === 'auth_required') {
    return 'request_access';
  }
  if (environment.runtime_health.offline_reason_code === 'auth_required') {
    return 'request_access';
  }
  if (environment.kind === 'gateway_environment' && desktopGatewayNeedsResolution(environment.gateway_status ?? 'unknown')) {
    return 'request_access';
  }
  if (environment.runtime_health.status === 'online'
    || environmentOpenOperationAvailable(environment)
    || providerRemoteOpenLooksAvailable(environment)) {
    return 'direct';
  }
  if (allowUncheckedPreflight && environmentOpenPreflightAvailable(environment)) {
    return 'preflight';
  }
  if (environment.runtime_operations.start.availability === 'available') {
    return 'start';
  }
  return 'direct';
}

export function environmentOpenFlow(environment: DesktopEnvironmentEntry): EnvironmentOpenFlow {
  return resolveEnvironmentOpenFlow(environment, true);
}

export function environmentOpenFlowAfterPreflight(environment: DesktopEnvironmentEntry): EnvironmentOpenFlow {
  return resolveEnvironmentOpenFlow(environment, false);
}

function providerPrimaryRoute(environment: DesktopEnvironmentEntry): DesktopLocalEnvironmentStateRoute | '' {
  if (environment.kind !== 'provider_environment') {
    return '';
  }
  // IMPORTANT: Provider Open and Runtime management use separate Provider
  // routes; neither may borrow credentials or transport from another card.
  return desktopCloudEnvironmentOpenRoute();
}

function providerRemoteRouteMenuAction(
  environment: DesktopEnvironmentEntry,
): EnvironmentActionMenuItemModel | null {
  if (environment.kind !== 'provider_environment' || providerPrimaryRoute(environment) === 'remote_desktop') {
    return null;
  }
  if (compact(environment.open_remote_session_key) !== '') {
    return {
      id: 'focus_control_plane_window',
      label: 'Focus remote window',
      action: {
        intent: 'focus',
        label: 'Focus remote window',
        enabled: true,
        variant: 'outline',
        route: 'remote_desktop',
      },
    };
  }
  if (environment.open_remote_session_lifecycle === 'opening') {
    return {
      id: 'control_plane_window_opening',
      label: 'Remote window opening…',
      action: {
        intent: 'opening',
        label: 'Remote window opening…',
        enabled: false,
        variant: 'outline',
        route: 'remote_desktop',
      },
    };
  }
  if (environment.remote_route_state === 'ready') {
    return {
      id: 'open_via_control_plane',
      label: 'Open',
      action: {
        intent: 'open',
        label: 'Open',
        enabled: true,
        variant: 'outline',
        route: 'remote_desktop',
      },
    };
  }
  return null;
}

function runtimeCloudLinkMenuAction(
  environment: DesktopEnvironmentEntry,
): EnvironmentActionMenuItemModel | null {
  // IMPORTANT: Provider-link controls live only on Local/SSH runtime cards.
  // Provider cards represent remote access permissions, not device management.
  if (!desktopEntryKindSupportsDirectRuntimeOperations(environment.kind)) {
    return null;
  }
  const target = environment.runtime_connection_target;
  if (!target) {
    return {
      id: 'connect_cloud_runtime',
      label: 'Connect Cloud',
      label_key: 'environmentAction.connectCloud',
      action: {
        intent: 'connect_cloud_runtime',
        label: 'Connect Cloud',
        label_key: 'environmentAction.connectCloud',
        enabled: false,
        variant: 'outline',
        disabled_reason: 'Choose an available Redeven Cloud Environment before connecting this runtime.',
      },
    };
  }
  if (runtimeHasUnsupportedLegacyControlPlaneLink(environment)) {
    const canDisconnect = target.can_disconnect_cloud
      || target.provider_connection_state === 'connected'
      || target.provider_connection_state === 'disconnecting';
    return {
      id: 'disconnect_cloud_runtime',
      label: 'Disconnect legacy control-plane link',
      label_key: 'environmentAction.disconnectLegacyControlPlane',
      action: {
        intent: 'disconnect_cloud_runtime',
        label: 'Disconnect legacy control-plane link',
        label_key: 'environmentAction.disconnectLegacyControlPlane',
        enabled: canDisconnect,
        variant: 'outline',
        ...(!canDisconnect ? { disabled_reason: 'The legacy control-plane link cannot be disconnected in its current state.' } : {}),
      },
    };
  }
  switch (target.provider_connection_state) {
    case 'authorization_required':
    case 'disabled':
    case 'error':
      return {
        id: 'connect_cloud_runtime', label: 'Restore Redeven Cloud connection', label_key: 'providerRecovery.restore',
        action: { intent: 'connect_cloud_runtime', label: 'Restore Redeven Cloud connection',
          label_key: 'providerRecovery.restore', enabled: target.can_connect_cloud, variant: 'outline' },
      };
    case 'retrying':
      return {
        id: 'connect_cloud_runtime', label: 'Reconnecting to Redeven Cloud', label_key: 'providerRecovery.retrying',
        action: { intent: 'connect_cloud_runtime', label: 'Reconnecting to Redeven Cloud',
          label_key: 'providerRecovery.retrying', enabled: false, variant: 'outline',
          disabled_reason: 'Redeven Cloud is reconnecting automatically.' },
      };
    case 'unknown':
      return {
        id: 'connect_cloud_runtime', label: 'Review Redeven Cloud connection', label_key: 'providerRecovery.restore',
        action: { intent: 'connect_cloud_runtime', label: 'Review Redeven Cloud connection',
          label_key: 'providerRecovery.restore', enabled: false, variant: 'outline',
          disabled_reason: 'The Runtime has not confirmed its Redeven Cloud connection.' },
      };
    case 'connected':
      return {
        id: 'disconnect_cloud_runtime',
        label: 'Disconnect from Redeven Cloud',
        label_key: 'environmentAction.disconnectFromProvider',
        action: {
          intent: 'disconnect_cloud_runtime',
          label: 'Disconnect from Redeven Cloud',
          label_key: 'environmentAction.disconnectFromProvider',
          enabled: true,
          variant: 'outline',
        },
      };
    case 'connecting':
      return {
        id: 'connect_cloud_runtime',
        label: 'Connect Cloud',
        label_key: 'environmentAction.connectCloud',
        action: {
          intent: 'connect_cloud_runtime',
          label: 'Connect Cloud',
          label_key: 'environmentAction.connectCloud',
          enabled: false,
          variant: 'outline',
          disabled_reason: 'A Redeven Cloud connection operation is already running.',
        },
      };
    case 'disconnecting':
      return {
        id: 'disconnect_cloud_runtime',
        label: 'Disconnect from Redeven Cloud',
        label_key: 'environmentAction.disconnectFromProvider',
        action: {
          intent: 'disconnect_cloud_runtime',
          label: 'Disconnect from Redeven Cloud',
          label_key: 'environmentAction.disconnectFromProvider',
          enabled: true,
          variant: 'outline',
        },
      };
    case 'unsupported':
      return {
        id: 'connect_cloud_runtime',
        label: 'Connect Cloud',
        label_key: 'environmentAction.connectCloud',
        action: {
          intent: 'connect_cloud_runtime',
          label: 'Connect Cloud',
          label_key: 'environmentAction.connectCloud',
          enabled: false,
          variant: 'outline',
          disabled_reason: 'Choose an available Redeven Cloud Environment before connecting this runtime.',
        },
      };
    case 'unlinked':
      break;
  }
  const canConnect = runtimeCloudLinkCanConnect(environment, target);
  const label = 'Connect Cloud';
  return {
    id: 'connect_cloud_runtime',
    label,
    label_key: 'environmentAction.connectCloud',
    action: {
      intent: 'connect_cloud_runtime',
      label,
      label_key: 'environmentAction.connectCloud',
      enabled: canConnect,
      variant: 'outline',
      ...(!canConnect ? { disabled_reason: 'Choose an available Redeven Cloud Environment before connecting this runtime.' } : {}),
    },
  };
}

function runtimeCloudLinkCanConnect(
  environment: DesktopEnvironmentEntry,
  target: DesktopRuntimeConnectionTarget,
): boolean {
  const plans = (environment.provider_environment_candidates ?? []).map((candidate) => (
    buildDesktopCloudRuntimeLinkPlan(target, candidate)
  ));
  return plans.some((plan) => plan.can_connect)
    || plans.some((plan) => plan.state === 'provider_environment_occupied');
}

const runtimeOperationMenuOrder: readonly DesktopRuntimeOperation[] = [
  'start',
  'stop',
  'restart',
  'update',
  'refresh',
];

function runtimeOperationIntent(operation: DesktopRuntimeOperation): EnvironmentActionIntent | null {
  switch (operation) {
    case 'start':
      return 'start_runtime';
    case 'stop':
      return 'stop_runtime';
    case 'restart':
      return 'restart_runtime';
    case 'update':
      return 'update_runtime';
    case 'refresh':
      return 'refresh_runtime';
    default:
      return null;
  }
}

function runtimeCloudLinkDisconnectMenuAction(
  environment: DesktopEnvironmentEntry,
): EnvironmentActionMenuItemModel | null {
  const target = environment.runtime_connection_target;
  if (!desktopEntryKindSupportsDirectRuntimeOperations(environment.kind) || !target || runtimeHasUnsupportedLegacyControlPlaneLink(environment)
    || target.cloud_link_state !== 'linked' || !target.can_disconnect_cloud) {
    return null;
  }
  if (!['authorization_required', 'disabled', 'error', 'retrying', 'unknown'].includes(target.provider_connection_state)) {
    return null;
  }
  return {
    id: 'disconnect_cloud_runtime',
    label: 'Disconnect from Redeven Cloud',
    label_key: 'environmentAction.disconnectFromProvider',
    action: {
      intent: 'disconnect_cloud_runtime',
      label: 'Disconnect from Redeven Cloud',
      label_key: 'environmentAction.disconnectFromProvider',
      enabled: true,
      variant: 'outline',
    },
  };
}

function runtimeOperationLabelKey(operation: DesktopRuntimeOperation): DesktopTranslationKey | undefined {
  switch (operation) {
    case 'start': return 'environmentAction.startRuntime';
    case 'stop': return 'environmentAction.stopRuntime';
    case 'restart': return 'environmentAction.restartRuntime';
    case 'update': return 'environmentAction.updateRuntime';
    case 'refresh': return 'environmentAction.refreshRuntimeStatus';
    default: return undefined;
  }
}

function runtimeOperationMenuItem(
  plan: DesktopRuntimeOperationPlan | undefined,
  operation?: DesktopRuntimeOperation,
  forceManaged = false,
): EnvironmentActionMenuItemModel | null {
  const resolvedOperation = plan?.operation ?? operation;
  if (!resolvedOperation) {
    return null;
  }
  if (!forceManaged && (!plan || plan.availability === 'hidden' || plan.menu_visibility === 'hidden')) {
    return null;
  }
  if (!forceManaged && plan?.menu_visibility === 'contextual' && plan.availability === 'unavailable') {
    return null;
  }
  const intent = runtimeOperationIntent(resolvedOperation);
  if (!intent) {
    return null;
  }
  const label = plan?.label ?? desktopRuntimeOperationLabel(resolvedOperation);
  const labelKey = runtimeOperationLabelKey(resolvedOperation);
  return {
    id: intent,
    label,
    ...(labelKey ? { label_key: labelKey } : {}),
    action: {
        intent,
        label,
        ...(labelKey ? { label_key: labelKey } : {}),
        // A diagnostic describes the current target; it never removes the
        // user's direct recovery controls. The main process remains the
        // authority and returns the concrete result for an idempotent action.
        enabled: forceManaged || plan?.availability === 'available',
        variant: 'outline',
        runtime_operation: resolvedOperation,
        runtime_operation_method: plan?.method ?? 'none',
        ...(!forceManaged && plan?.message ? { disabled_reason: plan.message } : {}),
      },
  };
}

function runtimeMenuActions(environment: DesktopEnvironmentEntry): readonly EnvironmentActionMenuItemModel[] {
  const items: EnvironmentActionMenuItemModel[] = [];
  if (environment.kind === 'gateway_environment') {
    const refreshPlan = environment.runtime_operations.refresh;
    items.push({
      id: 'refresh_runtime',
      label: 'Refresh access',
      label_key: 'gatewayAccess.refresh',
      action: {
        intent: 'refresh_runtime',
        label: 'Refresh access',
        label_key: 'gatewayAccess.refresh',
        enabled: refreshPlan?.availability !== 'blocked',
        variant: 'outline',
      },
    });
    return items;
  }
  const remoteRouteAction = providerRemoteRouteMenuAction(environment);
  if (remoteRouteAction) {
    items.push(remoteRouteAction);
  }
  if (desktopEntryKindSupportsDirectRuntimeOperations(environment.kind)) {
    for (const operation of runtimeOperationMenuOrder) {
      const item = runtimeOperationMenuItem(environment.runtime_operations[operation], operation, true);
      if (item) {
        items.push(item);
      }
    }
  }
  if (environmentSupportsDirectReinstall(environment)) {
    // IMPORTANT: Both choices reinstall the Runtime; data mode never selects an uninstall-only path.
    items.push({
      id: 'reinstall_target_wipe',
      label: 'Reinstall (erase data)',
      label_key: 'environmentAction.reinstallRedevenWipeData',
      action: {
        intent: 'reinstall_target',
        label: 'Reinstall (erase data)',
        label_key: 'environmentAction.reinstallRedevenWipeData',
        enabled: true,
        variant: 'outline',
        reinstall_mode: 'wipe_data',
      },
    }, {
      id: 'reinstall_target_preserve',
      label: 'Reinstall (keep data)',
      label_key: 'environmentAction.reinstallRedevenKeepData',
      action: {
        intent: 'reinstall_target',
        label: 'Reinstall (keep data)',
        label_key: 'environmentAction.reinstallRedevenKeepData',
        enabled: true,
        variant: 'outline',
        reinstall_mode: 'preserve_data',
      },
    });
  }
  const runtimeCloudLinkAction = runtimeCloudLinkMenuAction(environment);
  if (runtimeCloudLinkAction) {
    items.push(runtimeCloudLinkAction);
  }
  const runtimeCloudLinkDisconnectAction = runtimeCloudLinkDisconnectMenuAction(environment);
  if (runtimeCloudLinkDisconnectAction) {
    items.push(runtimeCloudLinkDisconnectAction);
  }
  if (!desktopEntryKindSupportsDirectRuntimeOperations(environment.kind)) {
    const refreshPlan = environment.runtime_operations.refresh;
    const refreshLabel = 'Refresh';
    items.push({
      id: 'refresh_runtime',
      label: refreshLabel,
      action: {
        intent: 'refresh_runtime',
        label: refreshLabel,
        enabled: refreshPlan?.availability !== 'blocked',
        variant: 'outline',
      },
    });
  }
  return items;
}

function environmentSupportsDirectReinstall(environment: DesktopEnvironmentEntry): boolean {
  if (environment.kind === 'local_environment') {
    return true;
  }
  return environment.kind === 'ssh_environment'
    && environment.managed_runtime_host_access !== undefined
    && environment.managed_runtime_placement !== undefined;
}

function blockedPrimaryActionGuidanceAction(
  environment: DesktopEnvironmentEntry,
  menuActions: readonly EnvironmentActionMenuItemModel[],
): EnvironmentGuidanceActionModel | null {
  const recoveryIntents: readonly EnvironmentActionIntent[] = [
    'start_runtime',
    'update_runtime',
    'restart_runtime',
    'connect_cloud_runtime',
  ];
  const recoveryAction = recoveryIntents
    .map((intent) => menuActions.find((item) => item.action.enabled && item.action.intent === intent))
    .find((item): item is EnvironmentActionMenuItemModel => item !== undefined) ?? null;
  if (!recoveryAction) {
    return null;
  }
  return {
    label: primaryGuidanceActionLabel(recoveryAction.action),
    emphasis: 'primary',
    action: recoveryAction.action,
  };
}

function primaryGuidanceActionLabel(action: EnvironmentActionModel): string {
  switch (action.intent) {
    case 'start_runtime':
      return 'Start';
    case 'update_runtime':
      return action.label;
    case 'restart_runtime':
      return 'Restart';
    case 'connect_cloud_runtime':
      return 'Connect';
    default:
      return 'Continue';
  }
}

function blockedPrimaryActionRefreshGuidanceAction(
  menuActions: readonly EnvironmentActionMenuItemModel[],
): EnvironmentGuidanceActionModel | null {
  const refreshAction = menuActions.find((item) => item.action.intent === 'refresh_runtime');
  if (!refreshAction) {
    return null;
  }
  return {
    label: 'Refresh',
    emphasis: 'secondary',
    action: refreshAction.action,
  };
}

function blockedRuntimePrimaryActionGuidanceActions(
  environment: DesktopEnvironmentEntry,
  menuActions: readonly EnvironmentActionMenuItemModel[],
): readonly EnvironmentGuidanceActionModel[] {
  const updateSource = menuActions.find((item) => item.action.enabled && item.action.intent === 'update_runtime');
  const restartSource = menuActions.find((item) => item.action.enabled && item.action.intent === 'restart_runtime');
  const startSource = menuActions.find((item) => item.action.enabled && item.action.intent === 'start_runtime');
  const stopSource = menuActions.find((item) => item.action.enabled && item.action.intent === 'stop_runtime');
  const refreshSource = menuActions.find((item) => item.action.intent === 'refresh_runtime');
  const maintenance = environmentRuntimeMaintenance(environment);
  const requestedSource = maintenance?.recovery_action === 'start_runtime'
    ? startSource
    : maintenance?.recovery_action === 'restart_runtime'
      ? restartSource
      : maintenance?.recovery_action === 'update_runtime'
        ? updateSource
        : updateSource ?? restartSource ?? startSource ?? stopSource;
  const primarySource = requestedSource;
  const primaryLabel = (() => {
    if (!primarySource) {
      return '';
    }
    if (primarySource.action.intent === 'update_runtime') {
      return environment.runtime_health.status === 'online' || maintenance?.has_active_work === true
        ? 'Update and restart…'
        : primarySource.action.label;
    }
    if (primarySource.action.intent === 'restart_runtime') {
      return environment.kind === 'local_environment' && environment.managed_runtime_placement?.kind !== 'container_process'
        ? 'Restart and open' : 'Restart…';
    }
    if (primarySource.action.intent === 'start_runtime') {
      return 'Start';
    }
    return primarySource.action.label;
  })();
  return [
    primarySource
      ? {
          label: primaryLabel,
          emphasis: 'primary',
          action: {
            ...primarySource.action,
            label: primaryLabel,
            ...(primarySource.action.intent === 'restart_runtime' && environment.kind === 'local_environment'
              && environment.managed_runtime_placement?.kind !== 'container_process'
              ? { label_key: 'environmentAction.restartRuntimeAndOpen' as const } : {}),
            ...(primarySource.action.intent === 'update_runtime' || primarySource.action.intent === 'restart_runtime' || primarySource.action.intent === 'start_runtime'
              ? { continue_open_after_completion: true }
              : {}),
          },
        }
      : null,
    refreshSource
      ? {
          label: 'Refresh',
          emphasis: 'secondary',
          action: refreshSource.action,
        }
      : null,
  ].filter((item): item is EnvironmentGuidanceActionModel => item !== null);
}

function runtimeMaintenanceSubject(environment: DesktopEnvironmentEntry): string {
  if (environment.managed_runtime_placement?.kind === 'container_process') {
    return environment.kind === 'ssh_environment' ? 'SSH container runtime' : 'local container runtime';
  }
  if (environment.kind === 'ssh_environment') {
    return 'SSH runtime';
  }
  if (environment.kind === 'local_environment') {
    return 'local runtime';
  }
  return 'runtime';
}

function blockedRuntimePrimaryActionTitle(
  environment: DesktopEnvironmentEntry,
  _snapshot: RuntimeServiceSnapshot | undefined,
): string {
  const maintenance = environmentRuntimeMaintenance(environment);
  if (maintenance?.kind === 'desktop_model_source_requires_runtime_update') {
    return 'Desktop model source needs update';
  }
  if (desktopRuntimeMaintenanceIsStaleLock(maintenance)) {
    return 'Start the runtime to continue';
  }
  if (desktopRuntimeMaintenanceRequiresRestart(maintenance)) {
    return 'Runtime restart required';
  }
  if (desktopRuntimeMaintenanceRequiresUpdate(maintenance)) {
    return runtimeUpdatePresentation().required_title;
  }
  return 'Runtime cannot open yet';
}

function blockedRuntimePrimaryActionDetail(
  environment: DesktopEnvironmentEntry,
  snapshot: RuntimeServiceSnapshot | undefined,
): string {
  const maintenance = environmentRuntimeMaintenance(environment);
  if (maintenance) {
    if (maintenance.kind === 'desktop_model_source_requires_runtime_update') {
      return `This ${runtimeMaintenanceSubject(environment)} needs an update before Desktop can make your local model settings available here. Update and restart the runtime first; Open stays separate and becomes available after the runtime is ready.`;
    }
    if (desktopRuntimeMaintenanceIsStaleLock(maintenance)) {
      return `This ${runtimeMaintenanceSubject(environment)} is not running. Start the runtime again; Open becomes available after the runtime reports ready.`;
    }
    if (desktopRuntimeMaintenanceRequiresRestart(maintenance)) {
      return `This ${runtimeMaintenanceSubject(environment)} needs a successful restart before it can open this environment. Restart the runtime, then open it again after it reports ready.`;
    }
    const updateAction = environment.runtime_health.status === 'online' || maintenance.has_active_work
      ? 'Update and restart the runtime first'
      : 'Update the runtime first';
    return `This ${runtimeMaintenanceSubject(environment)} needs an update before it can open this environment. ${updateAction}; Open stays separate and becomes available after the runtime is ready.`;
  }
  return runtimeServiceOpenReadinessLabel(snapshot);
}

function blockedPrimaryActionTitle(
  environment: DesktopEnvironmentEntry,
  action: EnvironmentActionModel,
): string {
  if (action.intent === 'connect_cloud_runtime') {
    return 'Connect to Redeven Cloud to continue';
  }
  if (action.intent === 'update_runtime') {
    return 'Update the runtime to continue';
  }
  if (action.intent === 'restart_runtime') {
    return 'Restart the runtime to continue';
  }
  return environment.kind === 'ssh_environment'
    ? 'Start the runtime to continue'
    : 'Start the local runtime to continue';
}

function blockedPrimaryActionDetail(
  environment: DesktopEnvironmentEntry,
  action: EnvironmentActionModel,
): string {
  if (action.intent === 'connect_cloud_runtime') {
    return 'Connect this runtime to a Redeven Cloud Environment first. Open stays separate and becomes available after the link is ready.';
  }
  if (action.intent === 'update_runtime') {
    if (environment.managed_runtime_placement?.kind === 'container_process') {
      return 'Open becomes available after Desktop updates the runtime package in this running container and the runtime reports ready.';
    }
    return environment.kind === 'ssh_environment'
      ? 'Open becomes available after Desktop updates the runtime on this SSH host and it reports ready.'
      : 'Open becomes available after Desktop completes the runtime update and it reports ready.';
  }
  if (action.intent === 'restart_runtime') {
    return environment.kind === 'ssh_environment'
      ? 'Open becomes available after Desktop restarts the runtime on this SSH host and it reports ready.'
      : 'Open becomes available after Desktop restarts the runtime and it reports ready.';
  }
  if (environment.managed_runtime_placement?.kind === 'container_process') {
    return 'Open becomes available once the runtime package is ready in this running container.';
  }
  return environment.kind === 'ssh_environment'
    ? 'Open becomes available once the runtime is ready on this SSH host.'
    : 'Open becomes available once the runtime is ready on this device.';
}

function specificRuntimeOfflineReason(environment: DesktopEnvironmentEntry): string {
  const reason = compact(environment.runtime_health.offline_reason);
  if (reason === '' || reason === 'The runtime offline / unavailable') {
    return '';
  }
  return reason;
}

function primaryActionOverlay(
  environment: DesktopEnvironmentEntry,
  menuActions: readonly EnvironmentActionMenuItemModel[],
): EnvironmentPrimaryActionOverlayModel | undefined {
  if (environment.window_state !== 'closed') {
    return undefined;
  }
  const openFlow = environmentOpenFlow(environment);
  if (openFlow === 'initialize') {
    const refreshAction = blockedPrimaryActionRefreshGuidanceAction(menuActions);
    return {
      kind: 'popover',
      tone: 'neutral',
      eyebrow: 'Environment setup',
      title: 'Initialize and open',
      detail: 'Redeven will check access, prepare this environment, start it, and open the workspace.',
      actions: [
        {
          label: 'Initialize and open',
          emphasis: 'primary',
          action: {
            intent: 'initialize_and_open',
            label: 'Initialize and open',
            enabled: true,
            variant: 'default',
          },
        },
        ...(refreshAction ? [{ ...refreshAction, emphasis: 'secondary' as const }] : []),
      ],
    };
  }
  if (openFlow === 'start') {
    const refreshAction = blockedPrimaryActionRefreshGuidanceAction(menuActions);
    return {
      kind: 'popover',
      tone: 'neutral',
      eyebrow: 'Environment ready to start',
      title: 'Start and open',
      detail: 'Redeven will start this environment and open the workspace when it is ready.',
      actions: [
        {
          label: 'Start and open',
          emphasis: 'primary',
          action: {
            intent: 'start_and_open',
            label: 'Start and open',
            enabled: true,
            variant: 'default',
          },
        },
        ...(refreshAction ? [{ ...refreshAction, emphasis: 'secondary' as const }] : []),
      ],
    };
  }
  if (openFlow === 'request_access') {
    return {
      kind: 'popover',
      tone: 'warning',
      eyebrow: 'Access required',
      title: 'Request access',
      detail: 'Redeven needs permission to reach this environment before it can open the workspace.',
      actions: [{
        label: 'Request access',
        emphasis: 'primary',
        action: {
          intent: 'request_open_access',
          label: 'Request access',
          enabled: true,
          variant: 'default',
          cloud_origin: environment.cloud_origin,
          cloud_id: environment.cloud_id,
        },
      }],
    };
  }
  if (environment.kind === 'provider_environment' && environment.control_plane_sync_state === 'auth_required') {
    return {
      kind: 'tooltip',
      tone: 'warning',
      message: 'Desktop needs fresh Redeven Cloud authorization before it can open or connect this Redeven Cloud Environment.',
    };
  }
  if (environment.kind === 'provider_environment' && providerPrimaryRoute(environment) === 'remote_desktop') {
    if (providerRemoteOpenLooksAvailable(environment)) {
      return undefined;
    }
    const refreshAction = blockedPrimaryActionRefreshGuidanceAction(menuActions);
    return {
      kind: 'popover',
      tone: 'warning',
      eyebrow: 'Remote route unavailable',
      title: providerRemoteLooksOffline(environment)
        ? 'Redeven Cloud reports offline'
        : environment.remote_route_state === 'provider_unreachable'
          ? 'Redeven Cloud is unreachable'
          : environment.remote_route_state === 'provider_invalid'
            ? 'Redeven Cloud response is invalid'
            : environment.remote_route_state === 'removed'
              ? 'Environment removed'
              : environment.remote_route_state === 'stale'
                ? 'Redeven Cloud status is stale'
                : 'Refresh Redeven Cloud status',
      detail: environment.remote_state_reason
        || 'Remote open is not ready yet. Open stays separate from runtime start and Redeven Cloud link actions.',
      actions: refreshAction ? [refreshAction] : [],
    };
  }
  if (environmentRuntimeMaintenance(environment) && !environmentOpenOperationAvailable(environment)) {
    const snapshot = environmentRuntimeService(environment);
    return {
      kind: 'popover',
      tone: 'warning',
      eyebrow: 'Runtime blocked',
      title: blockedRuntimePrimaryActionTitle(environment, snapshot),
      detail: blockedRuntimePrimaryActionDetail(environment, snapshot),
      actions: blockedRuntimePrimaryActionGuidanceActions(environment, menuActions),
    };
  }
  if (environment.runtime_health.status === 'online') {
    const snapshot = environmentRuntimeService(environment);
    if (runtimeServiceIsOpenable(snapshot) || environmentOpenOperationAvailable(environment)) {
      return undefined;
    }
    if (environmentRuntimeMaintenance(environment) || (snapshot?.open_readiness?.state === 'blocked' && !runtimeServiceAllowsOpenAttempt(snapshot))) {
      return {
        kind: 'popover',
        tone: 'warning',
        eyebrow: 'Runtime blocked',
        title: blockedRuntimePrimaryActionTitle(environment, snapshot),
        detail: blockedRuntimePrimaryActionDetail(environment, snapshot),
        actions: blockedRuntimePrimaryActionGuidanceActions(environment, menuActions),
      };
    }
    return {
      kind: 'tooltip',
      tone: 'warning',
      message: runtimeServiceOpenReadinessLabel(snapshot),
    };
  }
  if (environment.kind === 'external_local_ui' && environmentOpenOperationAvailable(environment)) {
    return undefined;
  }

  if (environmentOpenPreflightAvailable(environment)) {
    return undefined;
  }

  if (environment.runtime_health.freshness === 'unknown') {
    const refreshAction = blockedPrimaryActionRefreshGuidanceAction(menuActions);
    const recoveryAction = blockedPrimaryActionGuidanceAction(environment, menuActions);
    return {
      kind: 'popover',
      tone: 'warning',
      eyebrow: 'Status not checked',
      title: 'Refresh status to continue',
      detail: 'Desktop has not checked this runtime yet. Refresh status now, or start the runtime when you already know it is offline.',
      actions: [
        ...(refreshAction
          ? [{
              ...refreshAction,
              emphasis: 'primary' as const,
            }]
          : []),
        ...(recoveryAction
          ? [{
              ...recoveryAction,
              emphasis: 'secondary' as const,
            }]
          : []),
      ],
    };
  }

  const recoveryAction = blockedPrimaryActionGuidanceAction(environment, menuActions);
  if (recoveryAction) {
    const refreshAction = blockedPrimaryActionRefreshGuidanceAction(menuActions);
    return {
      kind: 'popover',
      tone: 'warning',
      eyebrow: 'Runtime offline',
      title: blockedPrimaryActionTitle(environment, recoveryAction.action),
      detail: blockedPrimaryActionDetail(environment, recoveryAction.action),
      actions: [
        recoveryAction,
        ...(refreshAction ? [refreshAction] : []),
      ],
    };
  }

  return {
    kind: 'tooltip',
    tone: 'warning',
    message: specificRuntimeOfflineReason(environment)
      || 'Runtime is offline or unavailable right now. Start it from its source, then refresh status.',
  };
}

export function buildProviderBackedEnvironmentActionModel(
  environment: DesktopEnvironmentEntry,
  _controlPlaneSyncState: DesktopControlPlaneSyncState = environment.control_plane_sync_state ?? 'ready',
): ProviderBackedEnvironmentActionModel {
  const displayState = buildEnvironmentDisplayStateModel(environment);
  const syncState = _controlPlaneSyncState;
  if (environment.reinstall_required === true && environmentSupportsDirectReinstall(environment)) {
    const refreshPlan = environment.runtime_operations.refresh;
    return {
      status_label: displayState.status_label,
      status_tone: displayState.status_tone,
      action_presentation: {
        kind: 'split_button',
        primary_action: {
          intent: 'reinstall_target',
          label: 'Reinstall',
          label_key: 'environmentAction.reinstallRedeven',
          enabled: true,
          variant: 'default',
          reinstall_mode: 'wipe_data',
        },
        menu_button_label: 'Actions',
        menu_actions: [{
          id: 'refresh_runtime',
          label: 'Refresh',
          label_key: 'environmentAction.refreshRuntimeStatus',
          action: {
            intent: 'refresh_runtime',
            label: 'Refresh',
            label_key: 'environmentAction.refreshRuntimeStatus',
            enabled: refreshPlan?.availability !== 'blocked',
            variant: 'outline',
          },
        }],
      },
    };
  }
  const primaryAction = primaryWindowAction(environment);
  const menuActions = syncState === 'auth_required' && environment.kind === 'provider_environment'
    ? [{
        id: 'request_open_access',
        label: 'Request access',
        action: {
          intent: 'request_open_access' as const,
          label: 'Request access',
          enabled: true,
          variant: 'outline' as const,
          cloud_origin: environment.cloud_origin,
          cloud_id: environment.cloud_id,
        },
      }]
    : runtimeMenuActions(environment);
  return {
    status_label: displayState.status_label,
    status_tone: displayState.status_tone,
    action_presentation: {
      kind: 'split_button',
      primary_action: primaryAction,
      primary_action_overlay: primaryActionOverlay(environment, menuActions),
      menu_button_label: 'Actions',
      menu_actions: menuActions,
    },
  };
}

export function buildControlPlaneStatusModel(
  controlPlane: DesktopControlPlaneSummary,
): ControlPlaneStatusModel {
  switch (controlPlane.sync_state) {
    case 'syncing':
      return { label_key: 'environmentStatus.checking', tone: 'primary',
        detail_key: 'runtimeMessage.providerRefreshingDetail', recovery_action: 'refresh' };
    case 'auth_required':
      return { label_key: 'environmentCenter.cloudSignInRequired', tone: 'warning',
        detail_key: 'environmentCenter.cloudSignInRequiredDetail', recovery_action: 'sign_in' };
    case 'provider_unreachable':
      return { label_key: 'environmentStatus.syncFailed', tone: 'warning',
        detail_key: 'runtimeMessage.providerReachFailedDetail', recovery_action: 'refresh' };
    case 'provider_invalid':
      return { label_key: 'environmentStatus.invalidResponse', tone: 'warning',
        detail_key: 'runtimeMessage.providerInvalidResponseDetail', recovery_action: 'refresh' };
    case 'sync_error':
      return { label_key: 'environmentStatus.syncFailed', tone: 'warning',
        detail_key: 'runtimeMessage.providerRefreshFailedDetail', recovery_action: 'refresh' };
    default:
      if (controlPlane.catalog_freshness === 'unknown') {
        return { label_key: 'environmentCenter.cloudAwaitingSync', tone: 'neutral',
          detail_key: 'environmentCenter.cloudAwaitingSyncDetail', recovery_action: 'refresh' };
      }
      return controlPlane.catalog_freshness === 'stale'
        ? { label_key: 'environmentStatus.statusStale', tone: 'warning',
          detail_key: 'runtimeMessage.providerStatusStaleDetail', recovery_action: 'refresh' }
        : { label_key: 'environmentStatus.authorized', tone: 'success',
          detail_key: 'runtimeMessage.providerAuthorizedDetail', recovery_action: 'refresh' };
  }
}

function environmentCardMeta(environment: DesktopEnvironmentEntry): readonly EnvironmentCardMetaItem[] {
  if (environment.kind === 'local_environment') {
    return [];
  }
  if (environment.kind === 'provider_environment') {
    return [
      {
        label: 'Redeven Cloud',
        value: environment.cloud_origin ?? '',
        monospace: true,
      },
      {
        label: 'ENV ID',
        value: environment.env_public_id ?? '',
        monospace: true,
      },
    ].filter((item) => item.value !== '');
  }
  if (environment.kind === 'gateway_environment') {
    return [
      {
        label: 'Gateway',
        value: environment.gateway_label ?? '',
      },
      {
        label: 'Transport',
        value: environment.gateway_connection_kind
          ? desktopGatewayConnectionKindLabel(environment.gateway_connection_kind)
          : '',
      },
      {
        label: 'Gateway Env ID',
        value: environment.gateway_env_id ?? '',
        monospace: true,
      },
    ].filter((item) => item.value !== '');
  }
  if (environment.kind === 'ssh_environment') {
    return [
      {
        label: 'Runtime root',
        value: environment.ssh_details?.runtime_root ?? '',
        monospace: true,
      },
      {
        label: 'Bootstrap',
        value: environment.ssh_details?.bootstrap_strategy === 'desktop_upload'
          ? 'Desktop upload'
          : environment.ssh_details?.bootstrap_strategy === 'remote_install'
            ? 'Remote download & install'
            : 'Automatic',
      },
    ].filter((item) => item.value !== '');
  }
  if (environment.kind === 'external_local_ui') {
    return [
      {
        label: 'Source',
        value: environmentSourceLabel(environment),
      },
    ];
  }
  return [];
}

export function buildEnvironmentCardModel(environment: DesktopEnvironmentEntry): EnvironmentCardModel {
  const displayState = buildEnvironmentDisplayStateModel(environment);
  if (environment.kind === 'local_environment' || environment.kind === 'wsl_environment') {
    const localEndpoint = compact(environment.local_ui_url);
    const targetPrimary = localEndpoint || 'This device';
    return {
      kind_label: environmentKindLabel(environment),
      status_label: displayState.status_label,
      status_tone: displayState.status_tone,
      runtime_started_label: displayState.runtime_started_label,
      target_primary: targetPrimary,
      target_secondary: '',
      target_primary_monospace: shouldUseMonospaceEndpoint(targetPrimary),
      target_secondary_monospace: false,
      meta: environmentCardMeta(environment),
    };
  }

  if (environment.kind === 'provider_environment') {
    const remoteEndpoint = compact(environment.remote_environment_url);
    const targetPrimary = remoteEndpoint
      || compact(environment.local_ui_url)
      || compact(environment.secondary_text)
      || 'Redeven Cloud environment';
    return {
      kind_label: 'Redeven Cloud',
      status_label: displayState.status_label,
      status_tone: displayState.status_tone,
      runtime_started_label: displayState.runtime_started_label,
      target_primary: targetPrimary,
      target_secondary: '',
      target_primary_monospace: shouldUseMonospaceEndpoint(targetPrimary),
      target_secondary_monospace: false,
      meta: environmentCardMeta(environment),
    };
  }

  if (environment.kind === 'gateway_environment') {
    const endpoint = compact(environment.gateway_endpoint_label);
    return {
      kind_label: 'Gateway',
      status_label: displayState.status_label,
      status_tone: displayState.status_tone,
      runtime_started_label: displayState.runtime_started_label,
      target_primary: environmentSourceLabel(environment),
      target_secondary: endpoint || environment.secondary_text,
      target_primary_monospace: false,
      target_secondary_monospace: endpoint !== '',
      meta: environmentCardMeta(environment),
    };
  }

  if (environment.kind === 'ssh_environment') {
    return {
      kind_label: 'SSH Host',
      status_label: displayState.status_label,
      status_tone: displayState.status_tone,
      runtime_started_label: displayState.runtime_started_label,
      target_primary: environment.secondary_text,
      target_secondary: environment.local_ui_url,
      target_primary_monospace: true,
      target_secondary_monospace: environment.local_ui_url !== '',
      meta: environmentCardMeta(environment),
    };
  }

  return {
    kind_label: 'Redeven URL',
    status_label: displayState.status_label,
    status_tone: displayState.status_tone,
    runtime_started_label: displayState.runtime_started_label,
    target_primary: environment.local_ui_url || environment.secondary_text,
    target_secondary: '',
    target_primary_monospace: true,
    target_secondary_monospace: false,
    meta: environmentCardMeta(environment),
  };
}

export function buildEnvironmentSettingsRuntimeModel(
  environment: DesktopEnvironmentEntry,
): Readonly<{
  running: boolean;
  status_label: string;
  status_tone: EnvironmentCardTone;
}> {
  // Revalidation does not replace an observed running state in the settings
  // summary. The live Environment still owns all operation availability.
  const card = buildEnvironmentCardModel(environment.runtime_health.status === 'online' && environment.runtime_health.freshness === 'checking'
    ? { ...environment, runtime_health: { ...environment.runtime_health, freshness: undefined } }
    : environment);
  return {
    running: environment.runtime_health.status === 'online',
    status_label: environment.kind === 'local_environment' && environment.local_environment_runtime_state === 'not_running'
      ? 'Not running' : environment.runtime_health.status === 'online' && environment.window_state !== 'open'
        ? 'Running' : card.status_label,
    status_tone: card.status_tone,
  };
}

export function environmentMatchesLibrarySearch(
  environment: DesktopEnvironmentEntry,
  query: string,
): boolean {
  return matchesEnvironmentSearch(environmentLibrarySearchText(environment), query);
}

export function environmentProviderFilterValue(environment: DesktopEnvironmentEntry): string {
  const cloudOrigin = compact(environment.cloud_origin);
  const cloudID = compact(environment.cloud_id);
  if (cloudOrigin === '' || cloudID === '') {
    return '';
  }
  try {
    return desktopControlPlaneKey(cloudOrigin, cloudID);
  } catch {
    return '';
  }
}

export function runtimeTargetEnvironmentLibraryFilterValue(
  runtimeTargetID: DesktopRuntimeTargetID,
): string {
  const normalizedTargetID = normalizeDesktopRuntimeTargetID(runtimeTargetID);
  return normalizedTargetID
    ? `${RUNTIME_TARGET_ENVIRONMENT_LIBRARY_FILTER_PREFIX}${normalizedTargetID}`
    : '';
}

export function runtimeTargetEnvironmentLibraryFilterTargetID(
  providerFilter: string,
): DesktopRuntimeTargetID | null {
  const activeFilter = compact(providerFilter);
  if (!activeFilter.startsWith(RUNTIME_TARGET_ENVIRONMENT_LIBRARY_FILTER_PREFIX)) {
    return null;
  }
  return normalizeDesktopRuntimeTargetID(
    activeFilter.slice(RUNTIME_TARGET_ENVIRONMENT_LIBRARY_FILTER_PREFIX.length),
  );
}

export function environmentMatchesProviderFilter(
  environment: DesktopEnvironmentEntry,
  providerFilter: string,
): boolean {
  const activeFilter = compact(providerFilter);
  if (activeFilter === '') {
    return true;
  }
  if (activeFilter.startsWith(RUNTIME_TARGET_ENVIRONMENT_LIBRARY_FILTER_PREFIX)) {
    const runtimeTargetID = runtimeTargetEnvironmentLibraryFilterTargetID(activeFilter);
    return runtimeTargetID !== null && environment.runtime_connection_target?.id === runtimeTargetID;
  }
  if (activeFilter === LOCAL_ENVIRONMENT_LIBRARY_FILTER) {
    return environment.kind === 'local_environment';
  }
  if (activeFilter === PROVIDER_ENVIRONMENT_LIBRARY_FILTER) {
    return environment.kind === 'provider_environment';
  }
  if (activeFilter === GATEWAY_ENVIRONMENT_LIBRARY_FILTER) {
    return environment.kind === 'gateway_environment';
  }
  if (activeFilter === URL_ENVIRONMENT_LIBRARY_FILTER) {
    return environment.kind === 'external_local_ui';
  }
  if (activeFilter === SSH_ENVIRONMENT_LIBRARY_FILTER) {
    return environment.kind === 'ssh_environment';
  }
  const environmentFilter = environmentProviderFilterValue(environment);
  if (environmentFilter === activeFilter) {
    return true;
  }
  if (activeFilter.startsWith(GATEWAY_SOURCE_FILTER_PREFIX)) {
    return environment.kind === 'gateway_environment'
      && environment.environment_source?.source_id === activeFilter.slice(GATEWAY_SOURCE_FILTER_PREFIX.length);
  }
  return false;
}

export function environmentLibraryCount(
  groups: readonly EnvironmentLibraryDisplayGroup[],
  query = '',
  providerFilter = '',
): number {
  return filterEnvironmentLibraryDisplayGroups(groups, query, providerFilter).length;
}

export function filterEnvironmentLibraryDisplayGroups(
  groups: readonly EnvironmentLibraryDisplayGroup[],
  query = '',
  providerFilter = '',
): readonly EnvironmentLibraryDisplayGroup[] {
  const search = query.trim().toLowerCase();
  return groups.filter(group => group.search_text.includes(search)
      && (providerFilter === GATEWAY_ENVIRONMENT_LIBRARY_FILTER && group.gateway_tab_id
        || group.member_entries.some(entry => environmentMatchesProviderFilter(entry, providerFilter))));
}

export type GatewaySourceFilterOption = Readonly<{
  value: string;
  label: string;
  count: number;
}>;

export function gatewaySourceFilterValue(gatewayID: string): string {
  const sourceID = desktopGatewaySourceID(gatewayID);
  return sourceID ? `${GATEWAY_SOURCE_FILTER_PREFIX}${sourceID}` : '';
}

export function gatewaySourceFilterSourceID(filterValue: string): string {
  const clean = compact(filterValue);
  return clean.startsWith(GATEWAY_SOURCE_FILTER_PREFIX)
    ? clean.slice(GATEWAY_SOURCE_FILTER_PREFIX.length)
    : '';
}

export function gatewayEnvironmentEntries(
  snapshot: DesktopWelcomeSnapshot,
): readonly DesktopEnvironmentEntry[] {
  return snapshot.environments.filter((entry) => entry.kind === 'gateway_environment');
}

export function filterGatewayEnvironmentEntries(
  snapshot: DesktopWelcomeSnapshot,
  query = '',
  sourceFilter = '',
): readonly DesktopEnvironmentEntry[] {
  return filterEnvironmentFacts(gatewayEnvironmentEntries(snapshot), query, environmentLibrarySearchText,
    entry => environmentMatchesProviderFilter(entry, sourceFilter));
}

export function gatewayEnvironmentCount(
  snapshot: DesktopWelcomeSnapshot,
  query = '',
  sourceFilter = '',
): number {
  return filterGatewayEnvironmentEntries(snapshot, query, sourceFilter).length;
}

export function gatewaySourceFilterOptions(
  snapshot: DesktopWelcomeSnapshot,
): readonly GatewaySourceFilterOption[] {
  return snapshot.gateway_sources
    .map((gateway) => {
      const value = gatewaySourceFilterValue(gateway.connection_id);
      return value
        ? {
            value,
            label: gateway.display_name || gateway.connection_id,
            count: 1,
          }
        : null;
    })
    .filter((option): option is GatewaySourceFilterOption => option !== null)
    .sort((left, right) => (
      left.label.toLowerCase().localeCompare(right.label.toLowerCase())
      || left.value.localeCompare(right.value)
    ));
}

export type GatewayRowModel = Readonly<{
  id: string;
  connection_id: string;
  gateway_label: string;
  environment_label: string;
  source_label: string;
  transport_label: string;
  status_label: string;
  status_tone: EnvironmentCardTone;
  endpoint_label: string;
  primary_action: EnvironmentActionModel;
}>;

export type GatewaySourceActionIntent =
  | 'start_gateway' | 'stop_gateway' | 'restart_gateway' | 'update_gateway' | 'reinstall_gateway'
  | 'manage_gateway_members'
  | 'refresh_gateway'
  | 'pair_gateway'
  | 'enable_gateway'
  | 'disable_gateway'
  | 'open_gateway_environment'
  | 'setup_gateway'
  | 'manage_gateway_service'
  | 'view_gateway_environments'
  | 'cancel_gateway_action';

export type GatewaySourceActionModel = Readonly<{
  intent: GatewaySourceActionIntent;
  reset_configuration?: boolean;
  label: string;
  enabled: boolean;
  variant: 'default' | 'outline';
  disabled_reason?: string;
}>;

export type GatewaySourceGuidanceModel = Readonly<{
  title: string;
  detail: string;
  tone: 'neutral' | 'primary' | 'success' | 'warning';
}>;

export function buildGatewayRowModel(environment: DesktopEnvironmentEntry): GatewayRowModel {
  const status = buildEnvironmentDisplayStateModel(environment);
  const action = buildProviderBackedEnvironmentActionModel(environment).action_presentation.primary_action;
  return {
    id: environment.id,
    connection_id: compact(environment.connection_id),
    gateway_label: compact(environment.gateway_label) || 'Gateway',
    environment_label: environment.label,
    source_label: environmentSourceLabel(environment),
    transport_label: environment.gateway_connection_kind
      ? desktopGatewayConnectionKindLabel(environment.gateway_connection_kind)
      : 'Gateway transport',
    status_label: status.status_label,
    status_tone: status.status_tone,
    endpoint_label: compact(environment.gateway_endpoint_label) || compact(environment.secondary_text),
    primary_action: action,
  };
}

export type GatewaySourceRowModel = Readonly<{
  connection_id: string;
  label: string;
  transport_label: string;
  status_label: string;
  status_tone: EnvironmentCardTone;
  endpoint_label: string;
  environment_count: number;
  environment_summary_label: string;
  environment_summary_detail: string;
  guidance: GatewaySourceGuidanceModel;
  primary_action: GatewaySourceActionModel;
  secondary_actions: readonly GatewaySourceActionModel[];
}>;

function gatewaySourceAction(
  intent: GatewaySourceActionIntent,
  label: string,
  variant: GatewaySourceActionModel['variant'] = 'outline',
  enabled = true,
  disabledReason?: string,
): GatewaySourceActionModel {
  return {
    intent,
    label,
    enabled,
    variant,
    ...(disabledReason ? { disabled_reason: disabledReason } : {}),
  };
}

function gatewaySourcePrimaryAction(gateway: DesktopGatewaySource): GatewaySourceActionModel {
  if (gateway.local_enabled === false) {
    return gatewaySourceAction('enable_gateway', 'Enable Gateway', 'default');
  }
  if (desktopGatewayCanManageService(gateway) && gateway.service_state?.can_start) {
    return gatewaySourceAction('start_gateway', 'Start Gateway', 'default');
  }
  if (desktopGatewayCanManageService(gateway) && gateway.service_state?.status === 'service_needs_update') {
    return gatewaySourceAction('update_gateway', 'Update Gateway', 'default');
  }
  if (desktopGatewayCanManageService(gateway) && gateway.service_state?.status === 'needs_reinstall') {
    return gatewaySourceAction('manage_gateway_service', 'Service maintenance', 'default');
  }
  if (gateway.status === 'pairing_required' || gateway.trust_state === 'unpaired') {
    return gatewaySourceAction('pair_gateway', 'Pair Gateway', 'default');
  }
  return gatewaySourceAction('refresh_gateway', 'Refresh', 'default');
}

function gatewaySourceSecondaryActions(gateway: DesktopGatewaySource): readonly GatewaySourceActionModel[] {
  const primaryAction = gatewaySourcePrimaryAction(gateway);
  const actions: GatewaySourceActionModel[] = [];

  const add = (action: GatewaySourceActionModel) => {
    if (action.intent === primaryAction.intent) {
      return;
    }
    actions.push(action);
  };

  if (gateway.local_enabled === false) {
    return actions;
  }

  if (desktopGatewayCanManageService(gateway)) {
    const state = gateway.service_state;
    if (state?.can_start) add(gatewaySourceAction('start_gateway', 'Start Gateway'));
    if (state?.can_stop) add(gatewaySourceAction('stop_gateway', 'Stop Gateway'));
    if (state?.can_restart) add(gatewaySourceAction('restart_gateway', 'Restart Gateway'));
    add(gatewaySourceAction('update_gateway', 'Update Gateway'));
    add(gatewaySourceAction('reinstall_gateway', 'Reinstall Gateway'));
  }
  add(gatewaySourceAction('refresh_gateway', 'Refresh'));
  if (gateway.status !== 'needs_setup') {
    add(gatewaySourceAction('disable_gateway', 'Disable', 'outline'));
  }

  return actions;
}

function gatewaySourceGuidance(gateway: DesktopGatewaySource): GatewaySourceGuidanceModel {
  const runtime = gateway.service_state;
  const runtimeStatus = runtime?.status ?? 'unknown';
  const manageable = desktopGatewayCanManageService(gateway);
  const needsSetup = gateway.status === 'needs_setup';
  const needsPairing = gateway.status === 'pairing_required' || gateway.trust_state === 'unpaired';
  const syncState = gateway.sync_state ?? 'idle';

  if (gateway.local_enabled === false) {
    return {
      title: 'Gateway disabled on this Desktop',
      detail: 'This Desktop is not syncing this Gateway or showing its environments.',
      tone: 'neutral',
    };
  }

  if (needsSetup) {
    return {
      title: 'Finish Gateway setup',
      detail: 'Complete the Gateway connection settings before Desktop can pair, start, or refresh this Gateway.',
      tone: 'warning',
    };
  }

  if (gateway.background_sync_running === true) {
    return {
      title: 'Refreshing Gateway',
      detail: 'Desktop is checking reachability and refreshing the environment catalog.',
      tone: 'primary',
    };
  }

  if (syncState === 'pairing_failed') {
    return {
      title: gateway.status === 'trust_changed' ? 'Gateway trust changed' : 'Pairing issue',
      detail: 'Desktop could not verify this Gateway identity. Review the Gateway target, then refresh this Gateway again.',
      tone: 'warning',
    };
  }

  if (syncState === 'gateway_unreachable' || syncState === 'catalog_failed') {
    return {
      title: 'Gateway refresh failed',
      detail: 'Desktop could not refresh this Gateway. Use Refresh to diagnose the target and show the next available service action.',
      tone: 'warning',
    };
  }

  if (!manageable) {
    return {
      title: needsPairing ? 'Preparing access-only Gateway' : 'Access-only Gateway',
      detail: needsPairing
        ? 'Pair this Gateway explicitly to load its environment catalog. The access-only Gateway is managed on its own host.'
        : 'Desktop can refresh the catalog and route Gateway Environments through this source, but it cannot start or stop this external Gateway service.',
      tone: needsPairing ? 'primary' : 'neutral',
    };
  }

  if (
    runtimeStatus === 'ssh_unreachable'
    || runtimeStatus === 'container_unavailable'
    || runtimeStatus === 'bridge_unavailable'
    || runtimeStatus === 'error'
  ) {
    return {
      title: 'Resolve the Gateway target',
      detail: 'Desktop cannot reach the SSH host, container, or bridge that runs this Gateway. Check the target settings before pairing or opening environments.',
      tone: 'warning',
    };
  }

  if (runtimeStatus === 'starting') {
    return {
      title: 'Gateway is starting',
      detail: 'Desktop is preparing the Gateway service. Pairing and catalog refresh will be available when it reports ready.',
      tone: 'primary',
    };
  }

  if (runtimeStatus === 'service_needs_update') {
    return {
      title: 'Update before continuing',
      detail: 'Install the Gateway service update, then Desktop can pair and refresh the environments this Gateway exposes.',
      tone: 'warning',
    };
  }

  if (runtimeStatus === 'needs_reinstall') {
    return {
      title: 'Gateway requires host maintenance',
      detail: 'Correct file access or recreate this Gateway’s local configuration on its host, then refresh. Disable this connection to keep using Desktop; Cloud authorizations are preserved.',
      tone: 'warning',
    };
  }

  if (runtimeStatus === 'not_started') {
    return {
      title: needsPairing ? 'Preparing Gateway' : 'Gateway is stopped',
      detail: needsPairing
        ? 'Desktop will refresh this managed Gateway to diagnose whether it should be started before catalog refresh.'
        : 'Desktop can start this Gateway from the actions menu, then Refresh can update its status and catalog.',
      tone: needsPairing ? 'primary' : 'warning',
    };
  }

  if (needsPairing) {
    return {
      title: 'Preparing Gateway trust',
      detail: 'Pair this Gateway explicitly before Desktop can show its environments.',
      tone: 'primary',
    };
  }

  if (runtimeStatus === 'ready') {
    return {
      title: 'Gateway is ready',
      detail: gateway.status === 'online'
        ? 'Desktop keeps this Gateway catalog synced. Open its environments from the Environments tab.'
        : 'The Gateway service is ready. Use Refresh to pair if needed and refresh the environment catalog.',
      tone: 'success',
    };
  }

  if (desktopGatewayNeedsResolution(gateway.status)) {
    return {
      title: 'Gateway issue',
      detail: 'Review the Gateway target, then refresh again when it is reachable.',
      tone: 'warning',
    };
  }

  return {
    title: 'Gateway catalog available',
    detail: 'Refresh this Gateway to pick up catalog changes; its environments are listed separately in the Environments tab.',
    tone: 'neutral',
  };
}

function gatewayEnvironmentSummaryLabel(environmentCount: number): string {
  if (environmentCount <= 0) {
    return 'No environments synced';
  }
  if (environmentCount === 1) {
    return '1 environment synced';
  }
  return `${environmentCount} environments synced`;
}

function gatewayEnvironmentSummaryDetail(
  gateway: DesktopGatewaySource,
  environmentCount: number,
): string {
  if (gateway.local_enabled === false) {
    return 'Sync paused on this Desktop. Gateway environments are hidden until you enable it again.';
  }
  if (environmentCount > 0) {
    return 'View and open these environments from the Environments tab filtered to this Gateway.';
  }
  if (gateway.background_sync_running === true) {
    return 'Desktop will add environments to the Environments tab when this Gateway refresh finishes.';
  }
  if (desktopGatewayNeedsResolution(gateway.status)) {
    return 'Resolve this Gateway before its managed environments can appear in the Environments tab.';
  }
  if (gateway.status === 'online' && gateway.permissions?.manage_attachments) {
    return 'Invite a Runtime to join this Gateway. Paired Desktops with access permission can open its members.';
  }
  return 'No Runtime members are currently registered with this Gateway.';
}

export function buildGatewaySourceRowModel(
  gateway: DesktopGatewaySource,
): GatewaySourceRowModel {
  const needsResolution = desktopGatewayNeedsResolution(gateway.status);
  const runtimeStatus = gateway.service_state?.status;
  const catalogFailed = ['pairing_failed', 'catalog_failed', 'gateway_unreachable'].includes(gateway.sync_state ?? '');
  const primaryAction = gatewaySourcePrimaryAction(gateway);
  const environmentCount = gateway.environments.length;
  return {
    connection_id: gateway.connection_id,
    label: gateway.display_name || gateway.connection_id,
    transport_label: desktopGatewayConnectionKindLabel(gateway.connection_kind),
    status_label: gateway.local_enabled === false
      ? 'Disabled'
      : runtimeStatus === 'not_started'
      ? 'Not started'
      : runtimeStatus === 'service_needs_update'
        ? 'Update available'
        : runtimeStatus === 'needs_reinstall'
          ? 'Needs attention'
        : catalogFailed
          ? 'Needs attention'
        : runtimeStatus === 'ready' && gateway.status !== 'online'
          ? 'Service ready'
        : gateway.background_sync_running === true
          ? 'Refreshing'
        : desktopGatewayStatusLabel(gateway.status),
    status_tone: gateway.local_enabled === false
      ? 'neutral'
      : catalogFailed
        ? 'warning'
      : gateway.status === 'online'
      ? 'success'
      : gateway.status === 'installing' || gateway.status === 'starting' || gateway.status === 'updating'
        ? 'primary'
        : runtimeStatus === 'not_started' || runtimeStatus === 'service_needs_update' || runtimeStatus === 'needs_reinstall'
          ? 'warning'
        : needsResolution
          ? 'warning'
          : 'neutral',
    endpoint_label: compact(gateway.endpoint_label),
    environment_count: environmentCount,
    environment_summary_label: gatewayEnvironmentSummaryLabel(environmentCount),
    environment_summary_detail: gatewayEnvironmentSummaryDetail(gateway, environmentCount),
    guidance: gatewaySourceGuidance(gateway),
    primary_action: primaryAction,
    secondary_actions: gatewaySourceSecondaryActions(gateway),
  };
}
