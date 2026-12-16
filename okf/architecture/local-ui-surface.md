---
type: Runtime Contract
title: Local UI surface
tags: [architecture, local-ui, runtime, security]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Local UI supports independent concurrent Desktop/browser sessions. Versioned SQLite owns one-shot authorization/spend; network policy owns exposure/password/certificates/migrations. Local UI bind parsing accepts `localhost`, canonical loopback IP literals, concrete non-loopback unicast IPv4 and IPv6 literals, and the `0.0.0.0` and `::` wildcards.

# Contract

## Mechanism
`localui.Server` binds agent, Code App server, bind spec, control socket path, Environment identity, diagnostics and optional gate.

Session maps serve cleanup only.

## Concurrent shutdown
Cancellation and shutdown share serialized close. Bound process-local locks serialize control/status startup and close with endpoint reads to prevent nil access and stale listener advertisement.

## Session event observation
Built-in events use authenticated Flowersec session HTTP. Bootstrap and native file/media requests acquire independently.

# Boundaries

Allow public shell GET/HEAD for login. Keep initial Activity and Workbench password and Unlock operable outside the inert workspace before privileged connection. On recovery expose the overlay while retaining inertness. Accept only canonical numeric-loopback or validated per-forward `.localhost` Host on the private listener. Distinguish next-start settings from live URLs.

# Evidence

- `redeven:internal/localui/localui.go:50` - Source.
- `internal/envapp/ui_src/src/ui/EnvAppShell.localAccess.e2e.test.tsx` covers placement/order. `scripts/checkPackagedRenderer.mjs` exercises production password input.
