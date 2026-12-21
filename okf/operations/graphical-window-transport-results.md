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

Runtime `5b4e303718adcb5e1b7e244dd306ab8043d2ad9d` (`GOWORK=off`) passed Chromium HTTP(S), numeric loopback and exact 4,194,321-byte transfer. Frames >32 MiB closed before upstream. Xpra 20/21 classes ran upstream only. Isolated Linux Runtime/LAN forwarding passed bounded blocking replies and shutdown after initial failure without queue growth. See [launcher](../architecture/remote-desktop-launcher.md).

# Boundaries

## macOS Boundary And Outstanding Work
Locked Apple Silicon reported screen/input grants. First capture, push and full gate remain unverified.

# Evidence

- Acquisition uses `internal/localui/window_transport_e2e_test.go` and `internal/codeapp/ui_src/scripts/checkWindowTransport.mjs`
- Check relay, duplex and frame counts with `internal/runtimeproxy/window_tunnel_browser_test.go` and `internal/codeapp/ui_src/scripts/checkWindowTunnel.mjs`
