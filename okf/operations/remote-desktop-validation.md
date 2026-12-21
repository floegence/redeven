---
type: Validation Guide
title: Current-desktop acceptance method
tags: [desktop, linux, macos, validation, performance]
lifecycle: active_evidence
reviewed_at: "2026-10-22"
---
# Summary

Qualify the desktop contract using published dependencies/GOWORK=off. Preserve failures and meet agreed-host thresholds before acceptance; integration, a picture, admitted input or synthetic fixture cannot substitute for real performance. The acceptance record owns measured results and remaining work.

# Contract

## Performance
Measure scrolling and owned window motion on documented low-latency links. Run three ≥60 s trials each at 1920×1080 and 2560×1440 regardless of 4K. Restore same-size lossless text within 500 ms of stopping.

# Boundaries

## Real-Host Qualification
`udesk24` GNOME Wayland is functional-only by user decision (2026-10-02). Require paint authority and focus per physical sample. Record recovery without uncertain key replay. Keep credentials and captures private. Playback delivery proves neither acoustics nor performance.

## Focused Verification
Run affected `GOWORK=off go test -race` checks for `internal/remotedesktop`, `internal/codeapp/appserver`, `internal/hostapps`, `internal/config` and Local UI access lifetime plus Swift `HostApplicationHostTests`.

# Evidence

- Browser/Electron checks use `internal/envapp/ui_src/scripts/checkRemoteDesktopViewer.mjs`, `desktop/scripts/fixtures/remote-desktop.ts`
- Test sessions/input with `internal/remotedesktop/socket_test.go`, `internal/remotedesktop/manager_test.go`
- Test permissions/displays with `internal/codeapp/appserver/remote_desktop_test.go`
