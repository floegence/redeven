---
type: UI Contract
title: Env App resource snapshots
tags: [ui, desktop, caching, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Floe owns disposable cache restoration/coalescing/fencing/persistence/eviction; Redeven verifies identity/projection. Resource lists retain successful data while refresh animates only its icon. Cache grants nothing; denial clears, connectivity failure retains facts with Retry.

# Contract

## Identity and authority
On authenticated connection request `GET /_redeven_proxy/api/ui-cache-scope` alongside session read confirmation. Scope grants no authority. Containers retain same-owner inventory across reconnects.

## Persistence and presentation
Use asynchronous Floe IndexedDB outside UI preferences. Refresh shared Codespaces inventory on activation without added polling or recovery loops.

## Actions and recovery
Resolve stale apps against current inventory before launch. Restore without installs, permission requests, process launch or lifecycle actions.

# Boundaries

Redeven confirms identity. Cached snapshots never authorize changes.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/envResourceCache.ts` - Source.
- `redeven:internal/codeapp/appserver/ui_cache_scope_test.go` - Tests.
