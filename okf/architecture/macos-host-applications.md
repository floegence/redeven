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

AppKit discovers standard, running and explicit absolute `.app` paths. Canonical path identifies app; localized metadata/system icon present it. Trusted Local opens natively; remote selected-window capture uses host-application protocol 2, separate from Computer Use. Verify bundle/process and reuse single-instance windows. Local focus/pre-frame waits grant no remote authority.

## Helper

One lazy signed Manager-owned Redeven Desktop Access.app (distinct Dev identity) serves catalog/app/desktop. Bare executable relays stdio; FloeNativeDesktop launches exact app via Launch Services before privacy APIs. Authenticated private media/control sockets and 128-message per-channel queues isolate credit/authorization/input. Empty inventory leaves helper idle until Runtime closes. Helper failure ends sharing, never apps; explicit open may recover. Native work stays upstream.

## Management

Explain screen recording vs accessibility; local launch needs neither. Request, fixed Settings and reveal helper are separate explicit actions. No automatic Settings from pending prompt. Show running `permission_app_name`, screen→input steps and one action, then Settings; omit input for view-only. Missing entry offers Finder/add guidance.

Visible setup/open, permission return and Check again call `check_permissions`; lock idle inspection/shutdown and renew only idle helper. Existing channels retain owner, concurrent probes defer without losing request; polling/hidden stays passive. Refresh both grants/catalogs/status; identity alone grants nothing. Applying permissions confirms share interruption and restarts only helper; probe fresh process. Keep Runtime/apps/feature intent; fence old input without replay. Settings navigation does not grant/revoke. [Pause](host-applications.md#feature-access) concerns feature intent.

Running inventory includes external regular/windowless apps. Bind bundle and opaque path/PID/launch generation. Graceful quit never force-kills or retargets; ACK doesn't prove exit. Stale/unavailable preserves errors/sharing, failed viewer cannot roll back stale session records.

## Windows

Separate present/unknown/confirmed-empty AX inventories. Live process waits for first window until release. Confirmed destruction starts last-window grace; surface replacement renews input generation without implying AX destruction. Missing pixels do not rewrite process exit. Terminals: application_exited, windows_closed, sharing_stopped. Runtime shutdown releases capture/routing/input without quit; next Runtime requires explicit sharing. [Acceptance](../operations/host-application-validation.md#contract) scopes evidence.

## Menus

Read AX menu explicitly. Remove Apple/system/cross-app branches structurally before issuing handles; first group literal app name. Empty/filtered/truncated containers aren't leaves. Verify exact app/capture-or-wait generation, ancestry and enabled current leaf. Invalid targets don't press/disrupt capture. AX cannot predict effects; native menus stay untouched.

## Picture

Capture limited by viewer DPR/native density/longest edge, no app resize or authority change. VideoToolbox H.264 can software-decode; encoder failure declared JPEG, decode failure explicit image renegotiation. Same resize preserves credit; ACK only decoded current generation. Log connection-to-frame and decode timing separately. FPS is ceiling; failure follows session recovery.

# Boundaries

Requires actual graphical login, macOS 13+ helper and explicit capture/input grants. No headless AppKit/VM/container/X11/XQuartz substitute. Protected/custom controls, separate-process dialogs and unusual ownership require qualification; builds do not certify every OS/Intel/app. Viewer close and quit remain distinct.

# Evidence

Native HostApplication/Accessibility files and tests own identity/windows/menus/capture/lifetime. internal/hostapps/macos{,_host}{,_test}.go covers helper routing/reaping/backpressure, permissions, streams and fencing.

November 8 published 0.27.1 qualification checked signed identity, Launch Services parentage, permission parity, local launch without grants, fresh PIDs and EOF/signal cleanup while fixture app survived. It did not qualify newly granted capture/input. November 9, the old helper reported screen=false while the same signed fresh bundle reported screen=true/input=false; TestMacPermissionNativeRenewalAndCapture verified idle renewal, 1600x900 H.264 and uninterrupted active capture during another check. No TCC grants changed or frames saved. Input-grant transitions remain fixture-only because helper accessibility was not granted. Focused Swift/Go race/browser/signature checks cover review/recovery/focus and old-channel fencing.
