---
type: Product Interaction Contract
title: Browser and desktop settings
tags: [ai, computer-use, settings, desktop, envapp]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Both carriers share Browser and desktop settings. Runtime capabilities, thread grants and extension consent are independent. The browser page presents connected profiles with their actual Chrome/Chromium marks, inline connection status, and a shared connect/refresh action row.

# Contract

## Overview and navigation

Computer use defaults on when `computer_use_enabled` is absent. On means discover/setup, not install/consent. Off leaves switch and historical evidence only; omit built-in desktop/browser tools and instructions, reject new operations and cancel/drain active work and capture before confirming. Plugin grants cannot override disablement. Re-enable preserves config/grants but never repeats work.

Both carriers place Browser and desktop (`browser`) between [Flower permissions](../ui/flower-setup-and-settings.md#settings-composition) and Extensions. Only Browser and desktop has the Environment switch. Keep it reachable without loading controls or probing disabled devices. Host Applications & Desktop belongs to Runtime Environment and installed plugin configuration to Plugins. Resources are independent of per-thread grants/model readiness.

Show actual Runtime hostname/platform and accessible rows for built-in Chromium, connected browsers and desktop/apps. Refresh Environment only; retain last observed profiles while pending. No manual conversation target picker or advanced endpoint discovery here; candidates load only in application-grant settings. Use bundled pinned browser/OS marks, generic for unknown, and localized status/diagnostics. Opening/enabling never downloads.

Extension setup opens the real browser Extensions page and reveals the prepared directory. Developer mode and drag happen in the browser, not a simulated switch/drop target. Opening either proves no install; only handshake confirms connection.

## Runtime observation and recovery

`GET computer/environment` reports hostname/platform, managed-browser and desktop capabilities, and live Chrome status. It grants nothing. For missing Linux components, explicit **Ask Flower to install** starts a separate same-Runtime repair thread with original-task reference via durable Send. Neither refresh nor verification submits original input. [Linux private desktop](computer-use-desktop.md#linux-private-desktop) distinguishes admission, installation and verification.

# Boundaries

The global Settings category embeds the existing browser controller. Contextual links retain exact thread/environment identity; unavailable targets never substitute another Runtime. Browser installation transfers capture admitted environment/incarnation transport independently of panel lifetime; reopening observes the same operation. Chrome guide steps survive category changes without preparing twice.

Inspection never selects a page, grants authority, starts a task or installs components. A lost selection stays unavailable until it is recovered or explicitly replaced; the settings dialog does not own Floret lifecycle.

# Evidence

- `redeven:internal/flower_ui/src/FlowerComputerConnections.tsx` - Source.
