---
type: Architecture Contract
title: Database schema migration ownership
tags: [architecture, storage, sqlite, migrations, upgrades]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Owners migrate their own stores. Validate full SQLite/WAL before readiness. Leave future, drifted, wrong-kind or unsupported state untouched. Block only the affected service. Never replace databases or repair upstream. Preserve every record on upgrade.

# Contract

## Redeven-owned stores
Declare SQLite kind and minimum/current versions. Validate existing data. Migrate atomically via contiguous `n -> n+1` edges, preserving records. Verify final shape exactly or roll back.

Process-locked `redeven_automation` v1→2 keys grants by publication, v2→3 recovers `published_revision` from definitions. Keep drafts, grants, runs and private platform bindings.

[Automation](automation-workflows.md) 9→10 imports locked `schedules.sqlite` once into `workflows.sqlite`. Snapshot v1 or transfer unmarked via previous owner on private copy. Verify owner, publication, occurrence and run. Roll back conflicts or missing enabled timers. Keep original offline. Write only workflows. Never restore over admissions. Resolve uncertainty by exact ID.

Upgrade Host identity after Registry with private journal and native checks. Never infer ownership from engines or reset data.

## Upstream-owned stores
Floret owns threads and migrations via published Runtime APIs. Never assume cross-store atomicity or copy lifecycle state.

# Boundaries

Exceptional owner resets require consent before release and end at distribution.

# Evidence

- `redeven:internal/persistence/sqliteutil/engine.go` - Source.
- `redeven:internal/persistence/sqliteutil/engine_test.go` - Tests.
