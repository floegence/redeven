---
type: Architecture Contract
title: Database schema migration ownership
tags: [architecture, storage, sqlite, migrations, upgrades]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Each repository migrates its own opaque stores. Validate full SQLite/WAL before readiness; contiguous atomic edges preserve records. Future, drifted, wrong-kind or unsupported state remains untouched. Failure blocks only its service without upstream repair or database replacement.

# Contract

## Redeven-owned stores
Declare stable SQLite kind, current/minimum versions, contiguous `n -> n+1` migrations, existing validation and exact final verification. Roll back on error.

Process-locked `redeven_automation` v1→2 keys grants by publication version. v2→3 recovers `published_revision` from retained definitions. Preserve unpublished edits, grants, runs and private platform bindings.

[Automation](automation-workflows.md) 9→10 imports locked `schedules.sqlite` once into `workflows.sqlite`. Snapshot native schema 1 or transfer unmarked ledger via previous owner on a private copy. Verify owner, publication, occurrence and run. Roll back conflicts or absent enabled timer sources. Keep original offline. Write only to workflows thereafter. Never restore over admissions. Reconcile uncertain effects by exact identity.

Upgrade Host identity after Registry via private journal and native verification. Never infer ownership from live engines or reset data.

## Upstream-owned stores
Floret owns canonical threads and migrations through published Runtime APIs. Never assume cross-store atomicity or copy upstream lifecycle state.

# Boundaries

Accept supported shapes only. Exceptional repository-owned pre-release resets require user consent and end permanently at distribution.

# Evidence

- `redeven:internal/persistence/sqliteutil/engine.go` - Source.
- `redeven:internal/persistence/sqliteutil/engine_test.go` - Tests.
