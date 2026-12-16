---
type: Interaction Contract
title: Remote desktop viewer interaction
tags: [desktop, viewer, interaction, input]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Published input/playback and session contracts own current-frame authority. Recovery keeps controls usable; disconnect stops media/input with confirmed removal or Retry. Frozen pixels never imply connection. This desktop-only policy does not apply to host application windows, which use their own upstream cursor contract.

# Contract

## Lock-screen input
Control mode arms physical unlock once paint and acknowledgement arrive in either order. Later acknowledgements preserve focus. Keep the lock screen visible. Rate-limit wait guidance without reporting failed authentication. Panels, socket loss, generation/mode changes and unpainted transitions disarm. Recheck frame, generation, controller and physical input on every event at the host.

## Input and clipboard
Floe owns composition, physical keys, gestures and release. Keep latest mouse/drag position only and submit at most 120 times per second.

## Toolbar and window
Use an isolated Desktop window or separate browser viewer. Ended sessions direct users to launcher instead of Reconnect.

Toolbar offers desktop controls only. Omit file browsing.

Disconnect closes that device. Enabled sound requires a live audio context after reconnect.

# Boundaries

[Launcher](remote-desktop-launcher.md) owns identity, readiness, preparation, approval reuse and feedback. [Sessions](remote-desktop.md) enforce painted control, generations and native authority.

# Evidence

- `internal/codeapp/appserver/remote_desktop_viewer/viewer.js` and `internal/codeapp/appserver/remote_desktop_viewer/viewer.html`: control state, input mapping, modal focus and disconnect lifecycle.

- `internal/codeapp/appserver/remote_desktop_viewer/viewer.css`: responsive grouped toolbar, visible action states, hidden retired pictures and native chrome insets.
