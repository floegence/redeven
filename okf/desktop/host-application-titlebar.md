---
type: Runtime Contract
title: Desktop host application titlebar
tags: [desktop, host-applications, ui]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Redeven renders the compact toolbar with native Desktop geometry. macOS capture and Xpra own commands and sessions. Require decoded target pixels before enabling the control. Preserve application-wide macOS quit confirmation. Never shut down the server or force-kill apps.

# Contract

## Layout
Share one 32 px bar with native window controls. Empty space drags only with popovers closed. Buttons and popovers accept pointer input.

## Appearance and language
Inline Floe `standalone.css` for primitives, fonts, 26 shell presets, floating material and focus without extra requests or waiting. Local CSS maps viewer layout and states to published tokens.

## Backend commands
Separate backend actions from picture presets. Preserve native macOS menu, window generation, frame credit and capture quality.

# Boundaries

On disconnect disable unavailable actions while retaining window and retry.

# Evidence

- `redeven:internal/codeapp/appserver/host_application_viewer/toolbar.js` and `viewer.js`

- `redeven:internal/envapp/ui_src/src/styles/hostApplicationSurfaces.browser.test.tsx` - Tests.
