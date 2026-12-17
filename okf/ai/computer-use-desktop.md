---
type: Desktop Integration Contract
title: Semantic desktop operations and explicit control
tags: [ai, computer-use, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

ComputerUseRuntime owns explicit macOS windows and private Linux Xvfb/D-Bus. HostApplicationCatalog supplies discovery. Check permission and bounded readiness on launch and selection. Published adapters deliver events under host control of identity, cancellation and privacy.

# Contract

## macOS windows

Swift inventories regular/accessory windows and bounded AX roles, labels, public values, actions, bounds and subtrees. Restore once and settle. List candidates unless unique. No shell launch or forced global attributes. Secrets require private takeover. `macos_accessibility/application_provided` and `truncated:false` describe collected AX only. Supplement sparse trees with screenshots or scoped scrolling.

## Native presentation

Desktop requests live display sizes in device pixels. A verified local session may use ScreenCaptureKit and Metal on macOS 14.2 or later. Each pull checks the admitted AX window, owning PID, WindowServer ID, visibility, geometry and safety. Only a unique, same-process attached AX sheet or popover can replace the visible surface. Its parent remains the input target. Rediscovery and focus do not authorize a sibling. Clear on minimization and check the same owner again before resuming.

The helper draws non-activating feedback only for a public local viewer. Directed pointer receipts share their normalized coordinates with [Flower](../ui/flower-computer-viewer.md). AX-only operations and keyboard delivery do not imply pointer input. Targeted screenshots exclude the decoration. Private control, scope changes, opt-out and viewer teardown remove it without cancelling the task.

## Explicit interaction and effects

floe-native-apps (0.26 contract, v0.27.1 pin) owns PID/window routing, pointer timing and pasteboard. Verify process, route, grants and cancellation. Serialize receipts. Missing WindowServer fails. Release only owned transitions at last position. AX activation needs consent.

Support hover, buttons, modifiers, holds, bounded sequences, text, selection, replacement and discovered actions/values. Reject split UTF-16 surrogates, directed AX ranges and unsupported controls before mutation. Require consented foreground for keys and clipboard, preserving repeat, modifiers and cleanup. Never retry directed input in foreground.

Use real copy/cut and distinct paste/fill. Require Full access, platform permission and explicit bytes/formats. Preserve concurrent copies and supplied clipboard on unknown consumption. Browser uses CDP/DOM with explicit synthetic controls. `setFiles` accepts supplied bytes only (16 files, 256 KiB encoded). Retain discovery, download and native-dialog authorization.

## Linux private desktop

Isolate Xvfb, D-Bus and AT-SPI from external sockets, environments and users. Report missing paths read-only. [Ask Flower to install](computer-use-environment-settings.md) starts same-host repair from canonical failure with current adapter, model, permission, cwd and bounded untrusted facts. Retain original input, refs and draft. No injected commands or UI installers.

Recover exact outbox identity without rebinding changed drafts or selection. Check host, confirm custom paths, require normal terminal approval and private permission. Inspect interruptions. Never request passwords or replay failed work.

Explicit RWX verification serializes control, refuses occupied desktops and checks X11, buses and screenshot. Success allows normal selection handshake. Failure dispatches nothing. Preserve questions, preferences and history. Discovery is independent. Passive refresh never launches.

# Boundaries

No lock screen, consent bypass or arbitrary app qualification.

# Evidence

computer_desktop_setup_integration_test.go, browser and Ubuntu cover repair, verification, idempotency and retained waits. Accessibility.swift/AppKit cover reads, effects, privacy and focus. Nov 3 passed 42 Swift, 259 browser and five Chromium scenarios plus macOS v0.26 source/CI. Release 41618377322 failed Linux downloads twice before native checks. Git retains inventories and consent interruptions.
