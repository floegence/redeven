---
type: Interaction Contract
title: Host application lifecycle and Linux instance recovery
tags: [applications, macos, linux, lifecycle]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Bind instances to opaque ID, owner, metadata, boot/PID/start, component and private backend. Window IDs can recur. Viewer release, window closure and process exit are separate. Force quit opens a loss warning. Only final confirmation sends the host request.

# Contract

## Cross-platform behavior
Closing Desktop or a popup releases only that client’s capture/proxy and route. On disconnect, reload or second view revoke stale input and reconnect the same live app. Closing the last window dismisses the viewer. The app controls process exit. Respect save and cancellation.

| State | macOS | Linux |
| --- | --- | --- |
| No window over 40 seconds | Wait with native menu/reopen | Wait on same process |
| Library Force quit | Exact AppKit instance | Owned backend and descendants |
| Runtime shutdown or exit | App stays discoverable | Verify surviving private display on reconnect |
| Running inventory | Logged-in regular apps | Caller-owned instances including detached and windowless |

### Accepted operations and visible state
Shell retains async quit/force-quit admission across views. Dismiss confirmation on acceptance. Poll live inventory until exact instances disappear. Ignore stale cache and retired Environment replies. Never retry or escalate automatically.

## Linux recovery
- Upstream supervises GIO, descendants and sandbox. Distinguish preparation, launcher failure, app exit, windows and first pixels. Keep Xpra readiness, final-window and audio-disable rules.
- Keep stable private browser profiles per owner/catalog app. Process-tree exit before first window fails even at status zero. Live processes may wait.
- Use Close all windows normally. Require kernel-confirmed exit before removing rows.

# Boundaries

Linux cannot generally quit or reopen via AppKit semantics or adopt arbitrary processes elsewhere. macOS needs graphical login and capture/input grants. Reboot, display loss, OS or cgroup cleanup can end apps. Recovery preserves ownership and never relaunches.

# Evidence

- [Linux instance lifecycle](#linux-recovery): surviving private backends, connection revocation and exact-instance controls.
- [Lifecycle acceptance](../operations/host-application-validation.md#contract): focused native and renderer scenarios.
