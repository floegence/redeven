---
type: Runtime Contract
title: Runtime session permission gates
tags: [architecture, security, session-security]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Runtime validates session metadata and supported app/channel pairs before intersecting control-plane and local policy. Read permits existing monitor/process observations; process termination independently requires execute and cannot inherit authority from visibility.

# Contract

## Mechanism
On control `grant_server` verify channel ID, endpoint ID and `floe_app`. Intersect declared RWX with `PermissionPolicy.ResolveCap` and store effective flags. Reject Code App or Port Forward sessions below stricter local requirements.

[System monitoring](runtime-system-monitoring.md) owns sampling, cache, accounting and recovery.

# Boundaries

Apply caps and per-app checks before `runDataSession` regardless of UI claims.

# Evidence

- `redeven:internal/config/permission_policy.go:13` - Source.
