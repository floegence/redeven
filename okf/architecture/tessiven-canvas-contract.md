---
type: Architecture Contract
title: Tessiven immutable canvases, DSL and display compatibility
tags: [architecture, tessiven, persistence]
lifecycle: contract
reviewed_at: "2026-11-14"
---
# Summary

Runtime owns canvas YAML, immutable revisions and atomic schema migration. Clients render a frozen data-only display contract. Ordinary edits preserve history; explicit permanent deletion uses durable cleanup receipts and published conversation APIs. Resource references never confer execution authority.

# Contract

## Canvas storage
Documents assign stable IDs to nodes, groups, services, instances, resources, relations and evidence. Every service needs an instance on an existing node; validation reports missing placements at the service's source location. Service kind describes responsibility independently of product, role or deployment format.

The `tessiven_canvas_library` SQLite lineage is v1 → v2 → v3 → v4. Upgrades preserve canvas identities, archive state, YAML/digests and idempotency receipts. v3 records conversation ownership in `flower_threads`, backfills exact v2 bindings and keeps `flower_thread_id` as the sole active root pointer. Ambiguous ownership fails transactionally. New/forked conversations retain prior ownership; selecting history never deletes journals. Creation replay cannot reactivate an older root.

Redeven serializes selection and execution admission by canvas. Canonical Floret activity, queued inputs, interactions, host work and descendants must settle before switching. Idle conversations can be reactivated. Fresh, migrated and reopened stores share schema verification; Floret journals remain opaque.

## Permanent deletion
`POST /canvases/{id}/delete` requires write permission and the confirmed latest version. Conversation cleanup also requires existing Flower read/write/execute authority. Under the canvas admission gate, verify ownership and idle roots/descendants, including pending interactions, host work and task processes. Busy or stale requests change nothing.

v4 durably records `deleting` and exact thread IDs before published Floret deletion and Redeven task-file/product cleanup. This blocks new creates, forks, turns, bindings and document writes. The descendant plan survives a crash after canonical parent deletion. Retry resumes the same confirmed canvas/version without implicit cancellation or unrelated resource effects. Until complete, the canvas remains visible/read-only with an explicit retry action.

Final cleanup atomically removes metadata, YAML versions, thread ownership and cleanup rows. Save/create receipts discard document payloads but retain the original fingerprint and opaque deleted identity, preventing delayed resurrection or idempotency-key reuse. Minimal deletion receipts prevent recreating the starter after the whole library is emptied. Version updates and ordinary deletes remain forbidden; only explicitly deleting canvases permit removal of their history. Connected services and user-referenced files/directories are unaffected.

## DSL versions
The contiguous v1 → v1.0.0 → v1.1.0 chain changes version only, retaining legacy layout. New writes use v1.1.0; unsupported or failed migration leaves source unchanged for explicit repair. Exact `vMAJOR.MINOR.PATCH` identities are independent of canvas revisions. Every supported edge needs executable migration and fixtures, source/target validation and semantic checks; paths must be unique, acyclic and complete.

Reads preserve saved YAML, digest and revision while projecting the current semantic shape. Creates, imports, full saves and exact edits persist current DSL snapshots, never bulk-rewrite history. Each DSL release verifies its mapping to the oldest supported display contract without granting resource authority.

## Display projection
`GET /_redeven_proxy/api/tessiven/presentation-contract` returns formats and capabilities. Display meanings remain independently frozen. Unknown well-formed capabilities are ignored; `group_layouts` enables authored packing, otherwise membership and relationships use automatic layout. Removing a format requires an explicit client compatibility window.

Unsupported source remains readable/exportable without guessed topology; integrity failure forbids export. Resource operations read original versions and enforce exact bindings and permissions. One normalized snapshot drives graph, selection, summaries, details and Flower references. Native bridges receive display data and revision identity, never credentials, historical YAML or downloaded renderer code.

# Boundaries

Runtime owns the library; Tessiven does not deploy, discover targets in the background or synchronize libraries between devices. Resource references are data, not authority. [Flower and operations](../ai/tessiven-runtime-operations.md#flower-document-tools) owns execution. Deletion uses published Floret APIs; no upstream database is opened or migrated.

# Evidence

`spec/tessiven/v1.1.0.schema.json`, `internal/tessiven/document.go` and their tests cover exact DSL identities, migration semantics and frozen presentation. `schema_test.go`, `deletion_test.go`, `internal/ai/tessiven_delete_test.go` and appserver tests cover upgrades/rollback, immutability, ownership, busy rejection, partial cleanup retry and resurrection protection.
