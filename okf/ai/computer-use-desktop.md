---
type: Desktop Integration Contract
title: Semantic desktop operations and explicit control
tags: [ai, computer-use, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

ComputerUseRuntime owns explicit macOS-window or private Linux Xvfb/D-Bus execution. Discovery reuses HostApplicationCatalog; selection/launch use current permissions and synchronized bounded readiness. Published native adapters deliver events while product authorization, cancellation, privacy and target identity remain authoritative.

# Contract

## macOS windows

Swift inventories regular/accessory windows and bounded AX roles/labels/nonsecret values/actions/bounds/subtrees. Restore minimized once and settle; zero/multiple windows return selection facts,no script shell launcher/lifecycle. Secrets use private takeover. macos_accessibility/application_provided coverage and truncated:false mean collected AX was uncut,not all visible data. Sparse AX may need screenshot/targeted scroll; never force global opt-in attributes.

## Explicit interaction and effects

Published floe-native-apps0.26 owns pointer/timed sequences/PID-window routing/pasteboard. Host checks process/target/permission/cancel and serializes factual receipts. Directed input needs live route; missing optional WindowServer fails without foreground fallback. Counts prove delivered events,not app effects. Cancel releases only owned posted transitions at last position; AX keeps foreground consent because apps can activate.

Facade supports hover/buttons/modifiers/holds,selection/text/ranges/all/replacement,discovered actions/values/bounded sequences. Reject split UTF16 surrogates,unsupported controls before mutation. Browser uses CDP/DOM/explicit synthetic control events. Native key/press/copy/cut/paste select consented foreground before dispatch because background chords may not execute menus; never retry foreground after directed input. AX ranges reject non-none direction. Retain modifiers/repeat and task-owned key/button cleanup.

Copy/cut retain real editing semantics,paste differs from fill. Clipboard needs Full access/platform permission,explicit bytes/formats. Supplied paste retains clipboard if consumption unknown and never overwrites concurrent user copy. Browser setFiles accepts supplied bytes only,max16/256KiB encoded,no arbitrary host paths. Discovery/download/native dialogs retain existing authority; unsupported conditions fail explicitly.

## Linux private desktop

Private Xvfb owns private D-Bus/AT-SPI; reject outside socket/env paths,never attach other users. Read-only environment inspection lists missing configured executables/paths. Exact canonical failure questions/diagnostics offer Ask Flower to install: separate conversation via current adapter/model/permission/cwd,bounded untrusted observations,original thread reference. No captured suggested commands or UI package-manager execution. Flower checks host,uses ordinary terminal approval,verifies X11/private buses/screenshot; custom paths require confirmation. Never ask passwords; unavailable private authorization is a blocker,admission is not success.

Preserve original draft/references/input. Durable outbox recovers exact repair identity; unrelated drafts/changed selection cannot be rebound by late replies. Interrupted package work requires inspection,no failed Computer replay. Explicit RWX verification serializes target control,refuses occupied desktop,checks without input/target change; passive refresh never starts it. Fresh successful resource check makes failed target selectable,normal handshake still applies. Readiness failure says input not dispatched; verification does not answer pending question. Private desktop does not imply application discovery. Existing owners retain preferences/history.

# Boundaries

Lock screen unsupported. Adapter fixtures do not certify arbitrary host/apps or bypass input-monitoring consent.

# Evidence

computer_desktop_setup_integration_test.go/browser and isolated Ubuntu scripts cover explicit repair/model-visible verification/idempotency/retained wait. Accessibility.swift/AppKit fixtures cover native reads/effects/privacy/focus. November3:42Swift/259focused browser/five Chromium scenarios passed; v0.26 macOS source/CI passed. Release41618377322 twice failed Linux downloads before native qualification,so Linux release remains unqualified. Git retains fixture inventories and consent-related interruptions.
