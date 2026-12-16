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
On documented low-latency links measure scroll and owned window motion at 1920×1080 and 2560×1440, three ≥60 s trials each. Require same-size lossless text within 500 ms of motion stopping. 4K cannot replace either.

# Boundaries

## Real-Host Qualification
User designated `udesk24` GNOME Wayland functional-only on 2026-10-02 after graphics measurements. Require current paint authority and focus per physical sample. Record recovery, avoid uncertain key replay. Exclude credentials and captures from Git and audits.

## Focused Verification
Run affected `GOWORK=off go test -race` checks for `internal/remotedesktop`, `internal/codeapp/appserver`, `internal/hostapps`, `internal/config` and Local UI access lifetime, plus Swift `HostApplicationHostTests`.

Playback delivery covers the generation only. Require separate acoustic, real-host and performance evidence.

# Evidence

- `internal/envapp/ui_src/scripts/checkRemoteDesktopViewer.mjs` and `desktop/scripts/fixtures/remote-desktop.ts` cover browser/Electron.
- `internal/remotedesktop/socket_test.go` and `internal/remotedesktop/manager_test.go` cover sessions/input.
- `internal/codeapp/appserver/remote_desktop_test.go` covers permissions and remembered displays.
