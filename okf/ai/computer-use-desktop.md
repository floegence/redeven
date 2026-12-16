---
type: Desktop Integration Contract
title: Semantic desktop operations and explicit control
tags: [ai, computer-use, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime owns explicit macOS windows and private Linux Xvfb/D-Bus. HostApplicationCatalog supplies discovery. Check permission and bounded readiness on launch and selection. Published adapters deliver events under host control of identity, cancellation and privacy.

# Contract

## macOS windows

Swift lists regular/accessory windows and bounded AX roles, labels, public values, actions, bounds and subtrees. Restore once and settle. Return candidates on zero or multiple windows. No shell launcher. Secrets require private takeover. macos_accessibility/application_provided and truncated:false describe collected AX only. Use screenshots or scoped scrolling for sparse trees. Never force global attributes.

## Explicit interaction and effects

floe-native-apps 0.26 owns PID/window routing, pointer timing and pasteboard. Check live process, route, grants and cancellation. Serialize delivery receipts. Missing WindowServer fails without foreground substitution. Release only owned posted transitions at last position. AX may activate and requires consent.

Support hover, buttons, modifiers, holds, bounded sequences, text, selection, replacement and discovered actions/values. Reject split UTF16 surrogates, directed AX ranges and unsupported controls before mutation. Native keys and clipboard commands need consented foreground before dispatch. Preserve repeat, modifiers and owned cleanup. Never retry directed input in foreground.

Copy/cut use real editing. Paste differs from fill. Require Full access, platform permission and explicit bytes/formats. Keep supplied clipboard on unknown consumption and preserve concurrent copies. Browser uses CDP/DOM and explicit synthetic controls. setFiles takes only supplied bytes (16 files, 256KiB encoded). Discovery, downloads and native dialogs retain authority.

## Linux private desktop

Isolate Xvfb, D-Bus and AT-SPI. Reject outside sockets, environments and other users. Report missing executables/paths read-only. [Ask Flower to install](computer-use-environment-settings.md) opens a separate same-host conversation from canonical failures with current adapter, model, permission, cwd and bounded untrusted facts. Keep original input, references and draft. Never inject suggested commands or run installers from UI.

Recover exact outbox identity. Late replies cannot rebind changed drafts or selection. Check host, use normal terminal approval and verify X11, buses and screenshot. Confirm custom paths. Stop on missing private permission. Never ask passwords or replay failed work. Inspect interrupted installs.

Explicit RWX verification serializes control and refuses occupied desktops without input or retargeting. Passive refresh never launches. Success permits selection with normal handshake. Failure reports no dispatch. Keep pending questions, preferences and history. App discovery is independent.

# Boundaries

No lock screen, consent bypass or arbitrary app qualification.

# Evidence

computer_desktop_setup_integration_test.go, browser and Ubuntu cover repair, verification, idempotency and retained waits. Accessibility.swift/AppKit cover reads, effects, privacy and focus. Nov 3 passed 42 Swift, 259 browser and five Chromium scenarios plus macOS v0.26 source/CI. Release 41618377322 failed Linux downloads twice before native checks. Git retains inventories and consent interruptions.
