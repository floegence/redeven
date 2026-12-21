---
type: Runtime Contract
title: Host application catalog, platforms and preparation
tags: [runtime, desktop, applications, security, ui]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Redeven authorizes catalog, instances and shares. Native libraries execute and prepare. Open Host Applications from Activity or Workbench. Full-permission `PUT /_redeven_proxy/api/{host-applications,remote-desktop}/access` requires explicit state. Read permits inventory and sessions.

# Contract

## Catalog

Derive owner from authorized metadata. Cap terminal shares at 48 per Runtime. Confirm unsaved loss before Force quit. Never escalate cancellation. Match card geometry and reduced motion.

## Feature access

Persist `host_access.applications` and `host_access.desktop` independently (`unconfigured`, `enabled`, `paused`). Infer once from passive legacy capabilities/sessions. Restore despite later grants. Keep old APIs and local launch. Pause fences launches, releasing only affected viewers and Desktop display/approval reuse. No reset/removal UI.

When both unconfigured show goals, browsing and setup. Explicit macOS helper restart ends shares. Keep selection/intent on reconnect. Only explicit completion enables, returns and launches selection. Dismissal cancels opening only.

Gear separates states/actions. Show setup prerequisites and enabled app tuning. Persistent sharing needs ready enabled Desktop. Collapse maintenance while either works. Collapse, pause, readiness loss or exit retires portals/writes. Keep drafts without replay/reopen. Refresh both on Settings return. See [Launcher](remote-desktop-launcher.md).

## Platforms
### Immutable launch plan
GIO resolves authorized entry. Require sandbox metadata beyond wrappers and full [preparation](#preparation).

### Private graphics and host services
Isolate display, socket, auth, runtime and bus per launch. Forbid desktop-wide bus and arbitrary process control. Require [real validation](../operations/host-application-validation.md#evidence).

### macOS initialization
[Native macOS](macos-host-applications.md) needs macOS 13+, packaged `redeven-computer-host` and graphical login. No headless AppKit, XQuartz or Xpra shadow.

## Preparation

Pin `go.mod` exactly without system mixing. [Applications](#catalog) restores environment. Read gates status, plan and observation. Upstream owns writer lease, cancel and idempotent chunks. [Desktop cache](../desktop/host-application-component-cache.md) owns seven-day/2GB reuse and progress.

Shell prepares, acquires, uploads and reconciles lost events. Retain named intent despite stale availability. Disposal clears auto-open only. Explicit Cancel requests host cancellation. Fence and close transport on retirement. See [consent](macos-host-applications.md).

# Boundaries

[macOS](macos-host-applications.md) owns launch/capture grants. [Linux](host-application-behavior.md#linux-recovery) probes before opening and owns recovery. Bound PNG data URI icons. Exclude audio, mic, webcam, printing and notification forwarding. Never install apps or activate unqualified bytes.

# Evidence

- `internal/hostapps/manager.go`, `linux.go` and `desktop.py` cover discovery and isolation.
- `internal/hostapps/linux_desktop.go`, `launch_failure.go`, `dependencies.go` and `setup.go` cover preparation.
- `internal/codeapp/appserver/host_applications.go`, `host_application_setup.go` and viewer tests check API authority.
