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

`computer_use_enabled` defaults on for discovery/setup. Off hides controls, tools and instructions but retains the switch, history, config and grants. Reject new operations and cancel/drain work and capture before confirmation. Plugins cannot override this setting. Re-enabling never repeats work.

Place `browser` between [Flower permissions](../ui/flower-setup-and-settings.md#settings-composition) and Extensions. Expose the Environment switch here alone without probing disabled devices. Runtime Environment owns Host Applications & Desktop, Plugins owns installed plugin settings. Load candidates only in application grants.

Show Runtime hostname/platform, accessible Chromium, browser and desktop/app rows with localized diagnostics and pinned browser/OS marks (generic if unknown). Retain profiles during Environment refresh. Opening/enabling downloads nothing. Open real Extensions and reveal the prepared directory for developer mode and drag. Require handshake to confirm connection.

## Runtime observation and recovery

`GET computer/environment` reports managed browser, desktop and live Chrome facts without grants. For missing Linux components, **Ask Flower to install** uses durable Send in a separate same-Runtime thread referencing the original. Keep admission, installation and verification distinct per [Linux private desktop](computer-use-desktop.md#linux-private-desktop). Never submit original input on refresh or verification.

# Boundaries

Global Settings embeds the browser controller. Pin contextual links to thread/Environment and transfers to admitted Environment/incarnation transport across panel closure. Resume observation and Chrome guidance without duplicate preparation. Inspection cannot select, install or run tasks. Recover or explicitly replace lost targets. Floret owns lifecycle.

# Evidence

- `redeven:internal/flower_ui/src/FlowerComputerConnections.tsx` - Source.
