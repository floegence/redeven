---
type: Runtime Contract
title: Host application catalog, platforms and preparation
tags: [runtime, desktop, applications, security, ui]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Redeven authorizes catalog, instances and independent shares; published native libraries own platform execution and preparation. Host Applications is available in Activity navigation and the Workbench launcher. Full-permission `PUT /_redeven_proxy/api/{host-applications,remote-desktop}/access` requires an explicit state.

# Contract

## Catalog

Require Read for inventory/sessions. Derive owner from authorized metadata. Bound terminal shares to 48 per Runtime. Confirm unsaved loss separately before Force quit. Never escalate cancellation. Match card geometry and reduced motion.

## Feature access

Persist `host_access.applications` and `host_access.desktop` independently as `unconfigured`, `enabled` or `paused`. Infer once from legacy passive capabilities/sessions and restore on startup regardless of later grants. Preserve legacy APIs and local launch. Pause fences launches, releasing only affected viewers and Desktop display/approval reuse. Preserve settings, apps, components and grants. No reset/removal UI.

If both unconfigured, show goals and allow browsing. Explain setup and next step. Explicit macOS permission/helper restart ends shares. Reconnect with retained selection/intent. Only explicit completion enables, returns to list and launches selected intent. Dismissal withdraws opening only.

Gear separates feature states/actions. Show prerequisites during setup and tuning for enabled Applications. Require ready enabled Desktop for persistent sharing. Collapse common maintenance while either works. Collapse, pause, readiness loss or exit retires portals/writes, preserving drafts without replay or reopen. Refresh both on Settings return. See [Launcher](remote-desktop-launcher.md).

## Platforms
### Immutable launch plan

GIO resolves authorized entry. Require sandbox metadata beyond wrappers and complete [preparation](#preparation).

### Private graphics and host services

Isolate display, socket, auth, runtime and bus per launch. No desktop-wide bus or arbitrary process control. Require [real validation](../operations/host-application-validation.md#evidence).

### macOS initialization

[Native macOS](macos-host-applications.md) requires macOS 13+, packaged `redeven-computer-host` and graphical login. No headless AppKit, XQuartz or Xpra shadow.

## Preparation

Use exact `go.mod` pins without partial system mixing. [Applications](#catalog) restores environment. Require Read for status, transfer plan and observation. Upstream owns writer lease, cancellation and idempotent chunks. [Desktop cache](../desktop/host-application-component-cache.md) owns seven-day/2GB reuse and progress.

Shell prepares, acquires, uploads and reconciles lost events. View names selected app and retains pending opening despite stale availability. Disposal withdraws auto-open only. Explicit Cancel requests host cancellation. Environment retirement fences and closes transport. See [helper consent](macos-host-applications.md).

# Boundaries

[macOS](macos-host-applications.md) owns native launch/capture permissions. [Linux](host-application-behavior.md#linux-recovery) probes capabilities before opening and owns recovery. Use bounded PNG data URI icons. Exclude audio, mic, webcam, printing and notification forwarding. Never install apps or activate unqualified bytes.

# Evidence

- `internal/hostapps/manager.go`, `linux.go`, `desktop.py` and tests cover discovery, isolation, sharing, stack checks, icons and literal arguments.
- `internal/hostapps/linux_desktop.go`, `launch_failure.go`, `dependencies.go`, `setup.go` and tests cover plans, probes, tools, state and failures.
- `internal/codeapp/appserver/host_applications.go`, `host_application_setup.go`, viewer and tests cover authenticated API, events, owner and bootstrap escaping.
