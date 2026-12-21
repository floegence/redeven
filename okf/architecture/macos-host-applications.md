---
type: Runtime Contract
title: macOS application authority, capture and lifecycle
tags: [runtime, desktop, applications, macos, security]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Runtime opens installed bundles as its macOS user. Bind capture/input to process and window generations. Remote input shares real foreground. Activate/raise target, then verify foreground, focused AX window and pointer ownership before injection. Local focus or waits grant nothing.

# Contract

## Discovery and input

AppKit finds standard, running and absolute `.app` paths. Use canonical identity, localized metadata and system icons. Launch Trusted Local natively. Verify bundle/process. Reuse single-instance windows. Separate protocol 2 remote capture from Computer Use.

## Helper

Lazily share signed Redeven Desktop Access.app across catalog/apps/desktop. Keep Dev identity distinct. Relay stdio. FloeNativeDesktop launches exact app via Launch Services before privacy APIs. Private authenticated media/control sockets isolate credit, auth and input (128 messages/channel). Keep helper until Runtime closes. Failure ends shares only. Recover on explicit open.

## Management

Explain screen recording then accessibility. View-only skips input. Local launch needs neither. Show `permission_app_name` stepwise. Separate request, fixed Settings and Finder reveal. Never auto-open Settings.

Run `check_permissions` on visible setup/open, permission return and Check again. Serialize idle inspection/shutdown. Renew only idle helper. Queue probes preserving requests/owners. Keep hidden checks and polls passive. Refresh grants, catalogs and status. Settings grants nothing. Confirm interruption before applying grants. Restart and probe helper alone. Keep [intent](host-applications.md#feature-access) without input replay.

Include regular external and windowless apps. Bind bundle and opaque path/PID/launch generation. Graceful quit cannot escalate or retarget. Verify exit after ACK. Stale/unavailable replies keep errors and shares. Viewer failure cannot revert state.

## Windows

Distinguish present, unknown and empty AX lists. Wait for first window while live until release. Confirm destruction before grace. Surface replacement renews input generation only. Preserve `application_exited`, `windows_closed` and `sharing_stopped`. Shutdown releases capture/routes/input. Reshare explicitly. See [acceptance](../operations/host-application-validation.md#contract).

## Menus

On explicit AX read strip Apple, system and cross-app branches before handles. Name first group literally. Skip empty, filtered or truncated containers. Verify app, capture/wait generation, ancestry and enabled leaf before press. Reject without capture loss. AX cannot predict effects or rewrite menus.

## Picture

Cap by DPR, native density and longest edge without resize or new rights. Allow VideoToolbox H.264 software decode. Declare JPEG on encode failure, renegotiate images on decode failure. Keep credit on equal resize. ACK current decoded frames. Time first frame and decode separately. Cap FPS. Use session recovery.

# Boundaries

Require macOS 13+, graphical login, helper and grants. No headless, VM, container, X11 or XQuartz substitute. Qualify unusual ownership, protected/custom controls and external dialogs per OS, architecture and app. Viewer close never quits.

# Evidence

See upstream HostApplication/Accessibility tests and `internal/hostapps/macos{,_host}{,_test}.go` for capture and helper lifecycle.

Nov 8 v0.27.1 verified signed launch, grant parity, grant-free local use and cleanup preserving apps. Nov 9 relaunch corrected stale screen=false to screen=true/input=false. `TestMacPermissionNativeRenewalAndCapture` verified idle renewal and uninterrupted 1600x900 H.264 recheck without TCC changes or saved frames. Input transitions remain fixture-only.
