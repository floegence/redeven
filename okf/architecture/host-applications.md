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

Read permission for inventory/sessions, owner from authorized metadata. Bound terminal shares to 48 per Runtime. Force quit requires distinct unsaved-work confirmation, never after cancellation automatically. Match loading cards to geometry and honor reduced motion.

## Feature access

Persist separate `host_access.applications`/`host_access.desktop` intent (`unconfigured`, `enabled`, `paused`). First legacy read initializes from passive capabilities/sessions; later grants don't change intent. Startup restores both. Pause fences launches, releases only its viewers and keeps settings/app/components/OS grants/other feature. Legacy unconfigured APIs remain; desktop also clears display/approval reuse. No reset/removal UI. Local launch independent.

Both unconfigured: goal first, browsing available. Setup explains purpose and next action. Explicit macOS permission/helper restart retains selected app and intent, ends shares, requires reconnect. Explicit completion enables and returns to list, launching only selected intent. Dismissal withdraws opening, not grants; background cannot enable paused access.

Icon gear opens separate states/actions. Missing prerequisites appear in explicit setup; tuning only in enabled Applications. Persistent sharing requires enabled/ready Desktop. Collapse shared maintenance while either usable. Collapse/pause/readiness/exit retires portals and writes, not drafts; no reopen/replay. Returning from macOS Settings refreshes both. [Launcher](remote-desktop-launcher.md) owns presentation.

## Platforms
### Immutable launch plan

GIO resolves authorized entry; missing sandbox metadata fails, wrapper isn't package evidence. [Preparation](#preparation) selects complete components.

### Private graphics and host services

Each launch owns private display/socket/auth/runtime/bus; no entire desktop bus or arbitrary process management. Require real package/desktop [validation](../operations/host-application-validation.md#evidence).

### macOS initialization

[Native macOS](macos-host-applications.md) owns launch/window/input/lifecycle. macOS 13+ uses packaged `redeven-computer-host` and graphical login: no private headless AppKit, XQuartz conversion or Xpra shadow.

## Preparation

Exact `go.mod` pins; no partial managed/system mix. [Applications](#catalog) owns environment restoration. Read for status/transfer plan/observation. Upstream owns private-root writer lease, cancellation and idempotent chunks. [Desktop cache](../desktop/host-application-component-cache.md) owns seven-day/2GB reuse/progress.

Shell owns prep/acquisition/upload/observation; view owns selected-app intent. Disposal withdraws auto-open only. Explicit Cancel requests host cancel; Environment retirement fences/closes transport. Lost events reconcile while active. Name selected app, don't reuse stale unavailable facts or suppress pending open. [macOS](macos-host-applications.md) owns helper/consent.

# Boundaries

The [macOS contract](macos-host-applications.md) owns native launch/capture; [Linux lifecycle](host-application-behavior.md#linux-recovery) owns display recovery. Icons are bounded PNG data URIs. Audio, microphone, webcam, printing and notification forwarding remain excluded.

Linux readiness uses capability probes; missing components block opening. macOS requires a native graphical session/permissions. Preparation never installs user apps or activates unqualified bytes. Closing a pending viewer withdraws automatic opening.

# Evidence

- `internal/hostapps/manager.go`, `linux.go`, `desktop.py` and adjacent tests: discovery, isolated lifecycle, sharing, installed-stack qualification, icons and literal arguments.
- `internal/hostapps/linux_desktop.go`, `launch_failure.go`, `dependencies.go`, `setup.go` and tests: published plan, capability checks, toolset selection, state placement and failure mapping.
- `internal/codeapp/appserver/host_applications.go`, `host_application_setup.go`, viewer and tests: authenticated API, events, owner gates and escaped bootstrap.
