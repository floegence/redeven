---
type: Architecture Contract
title: Flowersec transport for graphical windows
tags: [applications, desktop, transport, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Flowersec encrypts and multiplexes traffic with backpressure. Redeven owns resources, authorization and routes. Use active session HTTP for Env App management and the forward touch before opening. Fail closed on session loss even after admission and before viewer connection.

# Contract

## One session boundary for every backend
`WindowTransport` maps paths to `flowersec-proxy/http1` and `flowersec-proxy/ws`. Bound native attachment events. Suppress generic Code App transport injection on marked documents.

# Boundaries

[Web Center](web-environment-center.md) shares scoped acquisition/spend. Trust proxy-verified child origin and parent credentials. Honor backend media/input limits.

## Resource authority
Even viewing needs read/write/execute, active user-owned resource and matching launcher/Runtime/app origins. Bind spend to window kind, environment, port-forward app and Forward ID.

## Recovery and browser capability
Clear proxy cache on carrier failure. Honor HTTPS/trusted local origin limits.

# Evidence

- `internal/codeapp/ui_src/src/windowTransport.ts`, `windowTransport.test.ts` check routing and iframe lifetime.
- `internal/localui/window_transport.go`, `window_transport_test.go`, `window_transport_e2e_test.go` check authority.
