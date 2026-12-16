---
type: Runtime Contract
title: macOS application authority, capture and lifecycle
tags: [runtime, desktop, applications, macos, security]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Runtime opens installed macOS bundles as its user and binds capture/input to actual process/window generations. Remote input shares the real foreground session: activate/raise the bound window and verify foreground, focused AX window and pointer ownership before injection.

# Contract

## Discovery and input

AppKit finds standard, running and absolute `.app` paths. Use canonical identity, localized metadata and system icons. Trusted Local launches natively. Verify bundle/process and reuse single-instance windows. Remote capture uses host-application protocol 2 independently of Computer Use. Local focus or waits grant nothing.

## Helper

Manager lazily shares signed Redeven Desktop Access.app across catalog, apps and desktop with distinct Dev identity. The executable relays stdio. FloeNativeDesktop launches the exact app via Launch Services before privacy APIs. Authenticated private media/control sockets with 128-message queues per channel isolate credit, authorization and input. Keep idle helper until Runtime closes. Failure ends only shares. Explicit open may recover.

## Management

Explain screen recording then accessibility, skipping input for view-only. Local launch needs neither. Show `permission_app_name` and one step at a time. Separate request, fixed Settings and reveal actions. Never auto-open Settings. Guide missing entries via Finder.

Visible setup/open, permission return and Check again run `check_permissions`. Serialize idle inspection/shutdown. Renew idle helper only. Defer concurrent probes without losing requests or live owners. Keep hidden/poll checks passive. Refresh both grants, catalogs and status. Identity and Settings confer nothing. Applying grants confirms share interruption, restarts only helper and probes fresh process. Preserve feature [intent](host-applications.md#feature-access) and fence old input without replay.

Include regular external and windowless apps. Bind bundle and opaque path/PID/launch generation. Graceful quit cannot escalate or retarget. Verify exit after ACK. Stale/unavailable responses retain errors and shares. Viewer failure cannot revert session state.

## Windows

Distinguish present, unknown and confirmed-empty AX lists. Wait for first window while live until release. Confirmed destruction starts grace. Surface replacement renews input generation only. Missing pixels cannot change exit. Preserve `application_exited`, `windows_closed`, `sharing_stopped`. Runtime shutdown releases capture/routes/input. Require explicit reshare. See [acceptance](../operations/host-application-validation.md#contract).

## Menus

On explicit AX read strip Apple, system and cross-app branches before handles. Name first group literally. Exclude empty, filtered or truncated containers. Before press verify app, capture/wait generation, ancestry and enabled leaf. Reject without disrupting capture. AX cannot predict effects or rewrite native menus.

## Picture

Bound capture by DPR, native density and longest edge without resize or new rights. Allow VideoToolbox H.264 software decoding, declare JPEG on encoder failure and explicitly renegotiate images on decode failure. Preserve credit on identical resize. ACK current decoded frames only. Time first frame and decode separately. Cap FPS and use session recovery.

# Boundaries

Require macOS 13+, graphical login, helper and explicit grants. No headless, VM, container, X11 or XQuartz substitute. Qualify unusual ownership, protected/custom controls and external dialogs per OS, architecture and app. Viewer close never quits.

# Evidence

Upstream HostApplication/Accessibility tests cover windows, identity, menus, capture and lifecycle. `internal/hostapps/macos{,_host}{,_test}.go` covers helper routing, cleanup, pressure, permissions, streams and fencing.

Nov 8, 0.27.1 verified signature, Launch Services parent, permission parity, grant-free local launch and fresh PIDs with EOF/signal cleanup preserving fixture app. Nov 9, stale screen=false became screen=true/input=false on fresh signed launch. `TestMacPermissionNativeRenewalAndCapture` verified idle renewal and continuous 1600x900 H.264 during recheck without TCC changes or saved frames. Input transitions remain fixture-only. Swift, Go race, browser and signature checks cover recovery, review, focus and stale channels.
