---
type: Runtime Contract
title: Local UI surface
tags: [architecture, local-ui, runtime, security]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Desktop/browser sessions share SQLite one-shot authorization/spend. Network policy owns exposure, passwords, certs and migrations. Bind `localhost`, canonical loopback, concrete unicast IPv4/IPv6 literals, `0.0.0.0` or `::`. Session maps serve cleanup only.

# Contract

## Mechanism
`localui.Server` binds agent, Code App server, bind spec, control socket path, Environment identity, diagnostics and optional gate.

## Concurrent shutdown
Cancel and shutdown serialize close. Bound local locks serialize control/status startup and close with endpoint reads to avoid nil access or stale listeners.

## Session event observation
Use authenticated Flowersec session HTTP for built-in events. Bootstrap and native file/media acquire independently.

# Boundaries

Public shell GET/HEAD allows login. Keep Activity/Workbench password and Unlock outside inert workspace before privileged connection and on recovery overlay. Private listener requires canonical numeric-loopback or validated per-forward `.localhost` Host. Distinguish future settings from live URLs.

# Evidence

- `redeven:internal/localui/localui.go:50`
- `internal/envapp/ui_src/src/ui/EnvAppShell.localAccess.e2e.test.tsx` checks placement/order. `scripts/checkPackagedRenderer.mjs` checks production password input.
