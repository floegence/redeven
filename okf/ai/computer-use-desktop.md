---
type: Desktop Integration Contract
title: Semantic desktop operations and explicit control
tags: [ai, computer-use, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

ComputerUseRuntime controls explicit macOS windows and private Linux Xvfb/D-Bus. HostApplicationCatalog supplies discovery. Check permissions and bounded readiness on launch and selection. Published adapters deliver events under host identity, cancellation and privacy checks.

# Contract

## macOS windows

Swift lists regular/accessory windows with bounded AX roles, labels, public values, actions, bounds and subtrees. Restore once, settle and list ambiguous candidates. No shell launch or forced global attributes. Secrets require private takeover. `macos_accessibility/application_provided` and `truncated:false` cover AX only. Supplement with screenshots or scoped scrolling.

## Native presentation

Use device pixels. Verified macOS 14.2+ local sessions may use ScreenCaptureKit and Metal. Verify admitted AX window, PID, WindowServer ID, visibility, geometry and safety per pull. Only a unique attached same-process AX sheet/popover may replace the surface. Keep parent input. Never admit siblings via focus or rediscovery. Clear on minimize and recheck owner on resume.

Show non-activating [Redi](../ui/flower-computer-viewer.md) feedback only to public local viewers at normalized directed pointer coordinates. Exclude AX-only events, keys and targeted screenshots. Clear on private control, scope change, opt-out or teardown without canceling work.

## Explicit interaction and effects

floe-native-apps (0.26 contract, v0.27.1 pin) routes by PID/window and owns pointer timing and pasteboard. Check process, route, grants, cancellation and WindowServer. Serialize receipts. Release owned transitions at last position. AX activation needs consent.

Support hover, buttons, modifiers, holds, bounded sequences, text, selection, replacement and discovered actions/values. Reject split UTF-16 surrogates, directed AX ranges and unsupported controls before mutation. Keys and clipboard require consented foreground. Preserve repeat, modifiers and cleanup. Never retry directed input in foreground.

Use real copy/cut and distinct paste/fill with Full access, platform permission and explicit bytes/formats. Preserve concurrent copies and supplied clipboard on unknown consumption. Browser uses CDP/DOM and explicit synthetic controls. `setFiles` accepts supplied bytes only (16 files, 256 KiB encoded). Retain discovery, download and native-dialog grants.

## Linux private desktop

Isolate Xvfb, D-Bus and AT-SPI from external sockets, environments and users. Report missing paths read-only. [Ask Redi to install](computer-use-environment-settings.md) uses canonical failure, current adapter, model, grants, cwd and bounded untrusted facts. Preserve input, refs and draft. Forbid command injection and UI installers.

Recover exact outbox identity without rebinding changed drafts or selection. Verify host, confirm custom paths and require terminal approval and private permission. Inspect interruptions. Never request passwords or replay work.

Explicit RWX verification serializes control, refuses occupied desktops and checks X11, buses and screenshot before normal selection. Failure dispatches nothing. Preserve questions, preferences and history. Discovery stays independent. Passive refresh never launches.

# Boundaries

Exclude lock screen, consent bypass and arbitrary app claims.

# Evidence

computer_desktop_setup_integration_test.go and Accessibility.swift/AppKit cover repair and effects. Nov 3 passed 42 Swift, 259 browser and five Chromium cases plus macOS v0.26 source/CI. Git `072007763` retains the inventory and consent interruptions. Release 41618377322 failed Linux downloads twice before native checks.
