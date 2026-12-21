---
type: Interaction Contract
title: Host application lifecycle and Linux instance recovery
tags: [applications, macos, linux, lifecycle]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Bind opaque instance ID to owner, metadata, boot/PID/start, component and private backend. Window IDs recur. Separate viewer release, window close and process exit. Force quit warns of loss and sends the host request only after final confirmation. Never auto-escalate.

# Contract

## Cross-platform behavior
Closing Desktop/popup releases only that client’s capture/proxy and route. On disconnect, reload or second view revoke stale input and reconnect the same app. Last-window close dismisses viewer. App owns exit, save and cancellation.

| State | macOS | Linux |
| --- | --- | --- |
| Windowless >40 s | Wait with menu/reopen | Wait on same process |
| Library Force quit | Exact AppKit instance | Owned backend and descendants |
| Runtime exit | App stays discoverable | Verify private display on reconnect |
| Running | Logged-in regular apps | Caller-owned, even detached or windowless |

### Accepted operations and visible state
Shell keeps async quit/force-quit admission across views. Dismiss on acceptance. Poll live inventory until exact instances disappear. Ignore stale cache and retired Environment replies. Never auto-retry.

## Linux recovery

Upstream supervises GIO, descendants and sandbox. Distinguish preparation, launcher failure, exit, windows and first pixels. Keep Xpra readiness, final-window and audio-disable rules.

Keep private browser profiles per owner/catalog app. Tree exit before first window fails even at status zero. Live processes may wait. Prefer Close all windows. Remove rows only on kernel-confirmed exit.

# Boundaries

Linux lacks general AppKit quit/reopen or foreign process adoption. macOS needs graphical login and capture/input grants. Reboot, display loss, OS or cgroup cleanup can end apps. Recover ownership without relaunch.

# Evidence

- [Linux instance lifecycle](#linux-recovery) covers recovery.
- [Lifecycle acceptance](../operations/host-application-validation.md#contract) covers both platforms.
