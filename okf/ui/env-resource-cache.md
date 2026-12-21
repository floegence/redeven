---
type: UI Contract
title: Env App resource snapshots
tags: [ui, desktop, caching, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Floe owns disposable cache restoration, coalescing, fencing, persistence and eviction. Redeven verifies identity and projection. Refresh keeps results and animates only its icon. Denial clears data. Connectivity loss preserves confirmed facts and offers Retry.

# Contract

## Identity and authority
Request `GET /_redeven_proxy/api/ui-cache-scope` with session read confirmation on authenticated connection. Containers retain same-owner inventory across reconnects.

## Persistence and presentation
Use asynchronous Floe IndexedDB outside preferences. Refresh Codespaces on activation without new polling or recovery loops.

## Actions and recovery
Validate stale apps against current inventory before launch. Restore without installs, permission requests or lifecycle actions.

# Boundaries

Snapshots confer no authority.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/envResourceCache.ts`
- `redeven:internal/codeapp/appserver/ui_cache_scope_test.go`
