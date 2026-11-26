---
type: Acceptance Record
title: Graphical window native transport qualification
tags: [desktop, applications, transport, validation]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Published graphical transport passes direct, encrypted tunnel, authority and Linux checks. Host lock blocks active macOS capture/Electron fullscreen; locked-host refusal does not qualify unlocked use. Functional results remain separate from performance qualification.

# Contract

Runtime `5b4e303718adcb5e1b7e244dd306ab8043d2ad9d` used published dependencies with `GOWORK=off`. Chromium verified public HTTP(S), numeric loopback and exact 4,194,321-byte transfer; >32 MiB closed before upstream. Upstream covered Xpra 20/21 classes, not physical Xpra launch here. Isolated Linux Runtime/LAN forward qualified bounded blocking reply delivery and shutdown after the original failure; queue size did not grow. See [launcher](../architecture/remote-desktop-launcher.md) for current presentation.

# Boundaries

## macOS Boundary And Outstanding Work
The Apple Silicon helper reports authorized screen and input access but a locked host.

First-time capture, unlocked active capture and Electron fullscreen remain unqualified on this build. The product push/full gate was outside this run; prior Desktop results do not substitute for it.

# Evidence

- `internal/localui/window_transport_e2e_test.go` and `internal/codeapp/ui_src/scripts/checkWindowTransport.mjs`: direct browser and Electron resource-scoped acquisition.

- `internal/runtimeproxy/window_tunnel_browser_test.go` and `internal/codeapp/ui_src/scripts/checkWindowTunnel.mjs`: real relay, duplex integrity and the upstream frame-count assertion.
