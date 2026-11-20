---
type: Product Interaction Contract
title: Browser and desktop settings
tags: [ai, computer-use, settings, desktop, envapp]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

Both carriers share Browser and desktop settings. Runtime capabilities, thread grants and extension consent are independent. The browser page presents connected profiles with their actual Chrome/Chromium marks, inline connection status, and a shared connect/refresh action row.

# Contract

## Overview and navigation
Computer use defaults on, including configurations without `computer_use_enabled`. This enables discovery and task-specific setup, not installation or consent. When switched off, only the environment switch and read-only historical evidence remain. New provider requests omit built-in desktop/browser tools and their instructions. The host rejects new operations and cancels and drains active operations and capture before confirming disablement. Plugin grants cannot override the environment. Re-enabling preserves configuration and grants but does not repeat an interrupted action.

AI configuration contains Flower basic settings, Browser and desktop, and Extensions, in that order on both carriers. Env's Plugin configuration belongs to Plugins. Browser and desktop (`browser`) always remains reachable and owns the single environment switch before viewer cadence and connections. Disabled environments do not load computer controls or probe devices; administrators can re-enable from the same page. Basic settings and contextual grant or setup panels do not expose the switch. Host Applications & Desktop remains under Runtime Environment. Installation, profiles and connections remain Runtime resources, independent of per-thread grants and model readiness.

The overview identifies the actual Runtime hostname and platform, followed by one grouped settings list for the built-in browser, browser connections, and desktop/applications. Each entire row is a keyboard-accessible navigation control with aligned plain status text and a chevron. Narrow layouts place status beneath the description without shrinking the hit area. Built-in browser settings consistently use the Chromium mark. Conversation target status, manual page/app selection and its advanced endpoint discovery route are absent. Overview and browser refresh read only the environment; candidates load only for application grants in access settings. Opening or enabling never downloads.

Refresh retains the previous observed profiles until the response arrives. Disconnected states expose the connection action, while genuine diagnostics remain visible. Pairing details and permissions explanations use secondary disclosure. Both carriers bundle unchanged, hash-pinned theSVG browser and operating-system marks; unknown identities remain generic. Layout uses published Floe surfaces and tokens, reflows at narrow widths, and reserves asynchronous action geometry.

Extension installation presents two compact action rows: open the real browser Extensions page, then reveal the prepared folder in the host file manager. Instructions explicitly place Developer mode and folder dragging in the browser. Settings must not render simulated drop targets, browser switches or draggable folders; decorative brand marks imply no interaction. Paths, alternate installation and longer explanations stay in Help. Opening a page or folder is not installation evidence; only the existing browser handshake can confirm a connection.

Both carriers provide complete explicit localized copy.

## Runtime observation and recovery
`GET computer/environment` returns hostname, platform, managed-browser capability, desktop capability, and the existing live Chrome status snapshot. Capability is an observation, not an authorization or a guarantee that subsequent startup cannot fail.

Published Floe components already supply the required UI primitives, so this change is product integration rather than an upstream platform extension.

Missing Linux desktop components have an explicit **Ask Flower to install** action in diagnostics and the canonical setup question. It creates a separate same-Runtime conversation using the normal durable send contract, with a reference back to the original task. Opening diagnostics, passive refresh and desktop verification never submit the original input or retry its failed action. Repair admission, installation and verification are distinct facts; the executable repair contract is owned by [Linux private desktop](computer-use-desktop.md#linux-private-desktop).

# Boundaries

The global Settings category embeds the existing browser controller. Contextual links retain exact thread/environment identity; unavailable targets never substitute another Runtime. Browser installation transfers capture admitted environment/incarnation transport independently of panel lifetime; reopening observes the same operation. Chrome guide steps survive category changes without preparing twice.

Inspection never selects a page, grants authority, starts a task or installs components. A lost selection stays unavailable until it is recovered or explicitly replaced; the settings dialog does not own Floret lifecycle.

# Evidence

- `redeven:internal/flower_ui/src/FlowerComputerConnections.tsx` - Source.
