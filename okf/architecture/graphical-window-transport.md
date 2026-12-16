---
type: Architecture Contract
title: Flowersec transport for graphical windows
tags: [applications, desktop, transport, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Flowersec owns encrypted multiplexed transport/backpressure; Redeven resources/authorization/routes. Env App resource-management requests, including the forward touch immediately before opening a graphical window, use its active Flowersec session HTTP carrier.

# Contract

Fail closed without session transport, including between admission and viewer connection.

## One session boundary for every backend
`WindowTransport` maps paths to `flowersec-proxy/http1` and `flowersec-proxy/ws`. Bound native attachment events. Suppress generic Code App transport injection on marked documents.

# Boundaries

[Web Center](web-environment-center.md) uses the same scoped acquisition/spend. Trust proxy-verified child origin and parent credentials. Respect backend media/input capabilities.

## Resource authority
Require read, write and execute even for viewing, active user-owned resource and matching launcher/Runtime/app origins. Spend binds window kind, environment, port-forward app and Forward ID.

## Recovery and browser capability
Clear proxy cache on carrier failure. Honor browser HTTPS/trustworthy local origin restrictions.

# Evidence

- `internal/codeapp/ui_src/src/windowTransport.ts`, `windowTransport.test.ts` cover transport, route/spend and iframe lifetime.

- `internal/localui/window_transport.go`, `window_transport_test.go`, `window_transport_e2e_test.go` cover acquisition and direct authority.
