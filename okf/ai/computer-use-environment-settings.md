---
type: Product Interaction Contract
title: Browser and desktop settings
tags: [ai, computer-use, settings, desktop, envapp]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Both carriers share Browser and desktop settings. Runtime capabilities, thread grants and extension consent remain independent. Keep profiles during refresh with Chrome/Chromium marks, inline status and shared connect/refresh row. Opening/enabling downloads nothing.

# Contract

## Overview and navigation

`computer_use_enabled` defaults on. Off hides controls/tools/instructions, preserving switch, history, config and grants. Reject new operations and cancel/drain work and capture before confirmation. Forbid plugin overrides and replay on enable.

Place `browser` and the sole Environment switch between [Redi permissions](../ui/flower-setup-and-settings.md#settings-composition) and Extensions. Skip disabled devices. Keep Host Applications & Desktop in Runtime Environment, plugin settings in Plugins and candidates in app grants.

Show Runtime hostname/platform, accessible Chromium, browser and desktop/app rows, localized diagnostics and pinned browser/OS marks (generic if unknown). Open Extensions and reveal the prepared directory for developer mode and drag. Require handshake.

## Runtime observation and recovery

`GET computer/environment` reports managed browser, desktop and live Chrome without grants. **Ask Redi to install** missing [Linux components](computer-use-desktop.md#linux-private-desktop) uses durable Send in a linked same-Runtime thread. Separate admission, install and verification. Never resubmit on refresh or verification.

# Boundaries

Global Settings embeds the controller. Bind links to thread/Environment and transfers to admitted Environment/incarnation transport across panel closure. Resume observation and Chrome guidance without duplicate preparation. Inspection cannot select, install or run tasks. Recover or explicitly replace lost targets. Floret owns lifecycle.

# Evidence

- `redeven:internal/flower_ui/src/FlowerComputerConnections.tsx` - Source.
