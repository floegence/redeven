---
type: Architecture Contract
title: Tessiven immutable canvases, DSL and display compatibility
tags: [architecture, tessiven, persistence]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Runtime owns canvas YAML, immutable revisions and atomic schema migration. Clients render a frozen data-only display contract. Ordinary edits preserve history; explicit permanent deletion uses durable cleanup receipts and published conversation APIs. Resource references never confer execution authority.

# Contract

## Canvas storage

Stable IDs for nodes/groups/services/instances/resources/relations/evidence. Every service has an instance on an existing node or source-located validation error. Kind describes responsibility, independent of product/role/deploy format.

`tessiven_canvas_library` v1→v2→v3→v4→v5 retains IDs/archive/YAML/digests/receipts. v3 backfills exact v2 ownership into `flower_threads`; sole active root is `flower_thread_id`. Ambiguity aborts transaction. Preserve old journals through new/Fork/history; create replay cannot reactivate prior root. Serialize selection/execution; settle activity, queue, interactions, work and descendants first. Fresh/migrated/reopened share checks; upstream journals opaque.

v5 write `POST /canvases/{id}/organization` CASes independent pin/tag revision, preserves YAML/times/Flower, rejects deleting and invalidates. Trim unique sorted tags (12 max, 1–48 Unicode characters, no controls). Cascading cleanup. Exact tag filter; pinned/updated descending/ID cursor. Facets cover matching search/archive across pages.

## Permanent deletion

`POST /canvases/{id}/delete` requires write and latest confirmed version; chats also need existing Flower RWX. Gate exact owned idle roots/descendants, interactions/work/processes. Busy/stale changes nothing. v4 records `deleting` and exact IDs before canonical Floret and product/file cleanup, blocking new turns/creates/forks/binds/writes. Descendant plan survives parent loss; Retry same canvas/version, no implicit stop. Retain read-only row until complete.

Final transaction removes metadata/YAML/ownership/cleanup. Save/create receipts retain fingerprint/deleted ID, not payload; prevent delayed resurrection or key reuse. Minimal delete receipt prevents accidental starter recreate. Only explicit deletion removes history. Services and external files unaffected.

## DSL versions

v1→v1.0.0→v1.1.0 changes version only, keeps legacy layout. Write current; unsupported/failed unchanged. `vMAJOR.MINOR.PATCH` independent of revision. Require unique contiguous acyclic executable path, fixtures, source/target checks and semantic equality. Reads preserve saved YAML/digest/revision and project current meaning; creates/imports/saves/edits persist new snapshots, no bulk rewrite. Verify oldest supported display mapping without authority.

## Display projection

`GET /_redeven_proxy/api/tessiven/presentation-contract` reports independent frozen formats/capabilities. Ignore unknown valid capabilities; `group_layouts` enables authored packing, otherwise auto. Format removal needs client compatibility window. Unsupported source readable/exportable without inferred graph; integrity failure forbids export. Resolve resource effects against original version and exact authorization. One normalized snapshot drives graph/selection/summaries/details/references; native bridge gets display/revision only, no credentials/YAML/downloading renderer.

# Boundaries

Runtime owns the library; Tessiven neither deploys, discovers in background nor synchronizes libraries across devices. References grant no authority. [Flower and operations](../ai/tessiven-runtime-operations.md#flower-document-tools) owns execution. Deletion uses published Floret APIs; no upstream database is opened or migrated.

# Evidence

`spec/tessiven/v1.1.0.schema.json`, `internal/tessiven/document.go` and their tests cover exact DSL identities, migration semantics and frozen presentation. `organization_test.go`, `schema_test.go`, `deletion_test.go`, `internal/ai/tessiven_delete_test.go` and appserver tests cover upgrades/rollback, immutability, ownership, busy rejection, partial cleanup retry and resurrection protection.
