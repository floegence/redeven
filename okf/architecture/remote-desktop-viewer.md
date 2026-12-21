---
type: Interaction Contract
title: Remote desktop viewer interaction
tags: [desktop, viewer, interaction, input]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Published input/playback and session contracts govern current frames. Keep controls usable through recovery. Disconnect stops media/input with confirmed removal or Retry. Frozen pixels prove no connection. Host application windows retain separate upstream cursor rules.

# Contract

## Lock-screen input
Arm physical unlock in control mode after paint and acknowledgment in either order. Preserve focus and lock screen. Throttle guidance without implying failed login. Disarm on panels, socket loss, generation/mode changes or unpainted transitions. Recheck frame, generation, controller and physical input per host event.

## Input and clipboard
Floe owns composition, physical keys, gestures and release. Keep latest mouse/drag position only and submit at most 120 times per second.

## Toolbar and window
Use isolated Desktop windows or separate browser viewers with desktop controls only, excluding file browsing. Return ended sessions to launcher. Disconnect closes that device. Reconnected sound needs a live audio context.

# Boundaries

[Launcher](remote-desktop-launcher.md) owns identity, readiness, preparation, approval reuse and feedback. [Sessions](remote-desktop.md) enforce painted control, generations and native authority.

# Evidence

- `internal/codeapp/appserver/remote_desktop_viewer/viewer.js` and `internal/codeapp/appserver/remote_desktop_viewer/viewer.html` implement input, focus and disconnect.
- `internal/codeapp/appserver/remote_desktop_viewer/viewer.css` controls toolbar, actions, retired frames and insets.
