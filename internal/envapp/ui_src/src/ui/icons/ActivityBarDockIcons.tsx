import {
  ActivityRailGlyph,
  RailGlobe,
  RailSettings,
  RailSwitch,
  type ActivityRailIconProps,
} from '@floegence/floe-webapp-core/icons';
import { RediIcon } from './RediIcon';

// Shared navigation geometry and state belong to Floe; these names preserve the
// product adapter boundary without maintaining a second renderer or icon set.
export {
  RailFiles as ActivityBarFolderIcon,
  RailTerminal as ActivityBarTerminalIcon,
  RailMonitor as ActivityBarMonitorIcon,
  RailCode as ActivityBarCodespacesIcon,
  RailApplications as ActivityBarHostApplicationsIcon,
  RailContainers as ActivityBarContainersIcon,
  RailConnections as ActivityBarTessivenIcon,
  RailLaunchpad as ActivityBarPluginsIcon,
} from '@floegence/floe-webapp-core/icons';

export function ActivityBarPortsIcon(props: ActivityRailIconProps) {
  return <RailGlobe {...props} data-activity-bar-icon="web-services" />;
}

export function ActivityBarSwitchIcon(props: ActivityRailIconProps) {
  return <RailSwitch {...props} data-activity-bar-icon="switch-environment" />;
}

export function ActivityBarSettingsIcon(props: ActivityRailIconProps) {
  return <RailSettings {...props} data-activity-bar-icon="runtime-settings" />;
}

export function ActivityBarAutomationIcon(props: ActivityRailIconProps) {
  return (
    <ActivityRailGlyph
      {...props}
      identity="automation"
      shape={() => <circle cx="12" cy="12" r="8.25" />}
      detail={() => <path d="M12 7.25V12l3.25 2" fill="none" />}
    />
  );
}

export function ActivityBarDashboardIcon(props: ActivityRailIconProps) {
  return <ActivityRailGlyph {...props} identity="dashboard"
    shape={() => <path d="M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2Z" />}
    detail={() => <path d="M14 3v5h5M7 16a4.5 4.5 0 0 1 9 0m-4.5 1 2-3" fill="none" stroke-width="1.8" />} />;
}

export function ActivityBarDocsIcon(props: ActivityRailIconProps) {
  return <ActivityRailGlyph {...props} identity="docs"
    shape={() => <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />}
    detail={() => <path d="M13.5 3v5.5H19M8.5 12H15M8.5 16H13" fill="none" />} />;
}

export function ActivityBarProjectsIcon(props: ActivityRailIconProps) {
  return <ActivityRailGlyph {...props} identity="projects"
    lines={() => <path d="M5.25 21V4.5" />}
    shape={() => <path d="M5.25 4.5c2.5-1.6 4.8-1.5 7.3-.2 2.2 1.15 4.2 1.25 6.7.1v9.1c-2.5 1.15-4.5 1.05-6.7-.1-2.5-1.3-4.8-1.4-7.3.2Z" />} />;
}

export function ActivityBarMoreIcon(props: ActivityRailIconProps) {
  return <ActivityRailGlyph {...props} identity="more"
    shape={() => <g fill="currentColor" fill-opacity="1" stroke="none"><circle cx="6" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="18" cy="12" r="1.5" /></g>}
    outline={() => null} />;
}

/** Preserve the product's compact Redi artwork inside Floe's navigation frame. */
export function ActivityBarRediIcon(props: ActivityRailIconProps) {
  return (
    <RediIcon
      aria-hidden="true"
      {...props}
      variant="navigation"
      data-floe-rail-icon="flower"
      data-floe-rail-active={Boolean(props.active)}
    />
  );
}
