---
type: AI Persistence Contract
title: Flower thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Floret owns canonical Fork and deletion. Redeven authorizes access and coordinates settings, read state and file claims; the two stores do not commit atomically. A side conversation belongs to its initiating user under a specific parent. It becomes visible only after its canonical first send.

# Contract

## Fork
Before calling Floret, `ForkThreadWithOptions` requires RWX, a validated source ThreadID, endpoint, stable `client_request_id` and live settings for that endpoint/thread. Answer Fork supplies `source_item_id` for a committed assistant answer on the active path: include its history through that answer only. List Fork omits the anchor and retains the full current path. Reject invalid/uncommitted anchors and either Fork on single-conversation plugin creation drafts; plugin-managed Fork has its own contract.

Reachability follows that message selection. For each reachable, still-growing output, Floret freezes exactly the bytes visible in the same Fork snapshot. An already frozen reference retains its exact bound, including on a second Fork. The destination owns its retained bodies and artifacts independently: source appends and deletion cannot change them. Fork neither copies a live SQLite file nor transfers execution authority, pending approvals or provider continuation state.

Under the source file gate, look up the exact request read-only. For a new Fork, reject busy processes and stage working files before canonical creation. Replay preserves admitted edits; complete interrupted publication for the same request. After canonical creation reconcile storage failures, never delete the destination. Detail recovery retries only its load.

## Parent-scoped membership
Immutable `side_of_thread_id` names a root in the same endpoint/namespace, distinct from canonical fork origin and SubAgent `parent_thread_id`. A member prevents catalog removal of its parent. v17→18 preserves existing membership; v19 binds the initiating user independently of connection, read state and transient execution authority. Hide unattributed v18 rows unless the canonical first-send key and matching durable execution prove ownership; never infer it or membership from transcript text.

Exclude side rows from root navigation, pins, global queries and ordinary settings. Bind authorized endpoint, namespace, parent and child for scoped settings. Commit membership and resource claims together; neither proves first-send acceptance. Page indexed parent candidates; expose only those with matching immutable reference-fork origin and canonical first send. Missing send means replay only. Neither legacy root deletion nor orphan adoption/deletion may consume these forks, even before catalog registration.

`StartSideTurn` serializes first Send with parent deletion. Its key is `side1-` plus lowercase hex SHA-256 of the following UTF-8 fields, each prefixed by its uint64 big-endian byte length, in order: `flower.side-turn.v1`, nonce, parent, storage generation, exact question, staging scope, decimal passage count; per passage: item ID, source-text SHA-256, snapshot reuse (`true`/`false`), label, exact selection; decimal attachment count, then each ID in order. The upload capability is header-only, outside hash and body. Derive distinct Fork/Send keys; changed fields conflict, exact replay returns the original destination, not the current parent leaf.

For a new Fork, check saved passages under the parent edit lock. `SIDE_PASSAGE_CHANGED` names one zero-based index in the frozen request; confirmation covers only that passage. Stage the original workspace with request provenance before Fork. Retain its matching stage or renamed copy while the canonical destination exists; never reconstruct from later parent files.

For first-send uploads validate `side-draft:{parent}:{nonce}`, capability, ownership, order and turn limits before creating the fork. Claim for the child, not the parent. Keep staging until canonical acceptance and release on receipt; accepted replay does not reopen staging. Continuations stage for the child and submit via the parent. Desktop binds staging, multipart transfer and command to one Runtime incarnation.

Ordinary projections declare `persistent_side_threads: create|existing_only`; missing/unknown enables neither UI. `ai.side_thread_creation_enabled` opts into new forks only: disabling creation preserves exact replay, continuation, read and delete. Transport grants nothing; client and server independently check mutation permission.

Side membership is not SubAgent execution ownership. Deliver events only to the matching authorized side subscription. A side run queries only itself, not later parent history. Cold recovery verifies persisted execution identity against the destination catalog. Session RPC readers use parent-scoped `listSideThreads` and bounded `openSideThread`; start/send/stop/delete require full access. Child ID grants nothing. First Send returns the HTTP-equivalent receipt. RPC `601601` carries the decimal passage index; `601602` means creation disabled. Neither is an indeterminate outcome. Use authenticated HTTP for staged uploads; never send the capability in RPC JSON. Exclude these RPCs and side URLs from Env live debug capture.

`GET threads/{parent}/side/{child}/stream` is independent. Register under the family lock after rechecking membership; baseline includes child summary and viewer read state. Bind child history revision to its observer. Removal retires subscribers and queued data; reconnect reauthorizes. Desktop names the running environment and startup timestamp; retained panels cannot boot or follow a replacement Runtime.

## Deletion
Read endpoint-scoped settings first; canonical deletion precedes product cleanup. With side members, reject legacy delete even with force. Full-access `threads/{parent}/side/deletion` review returns count and digest of generation, principal, parent and sorted exact child IDs, including attributable unpublished forks. Recheck under the family lock before any delete; changes require fresh review. Delete children first. On cleanup failure preserve parent and prior deletions; review what remains before reconfirming. Single-child deletion binds its authorized parent and never cascades to siblings.

After destructive confirmation Flower sends `force=true`; retire the cache entry only on HTTP success. No operation ID, durable intent, pending/committed/failed UI or asynchronous deletion progress.

# Boundaries

No product saga, source/destination turn or run map, Floret fork result, canonical title or Agent lifecycle snapshot. Adoption cannot authorize a foreign source, substitute destinations or reconstruct canonical content. Never edit/read Floret tables or restore deleted canonical threads. Deletion retries use typed Floret deleted/not-found outcomes and the current catalog row, not error text, polling or a recovery projection.

# Evidence

- `redeven:internal/ai/threads.go` - Source.
- `redeven:internal/ai/threadstore/orphan_adoption_test.go` - Tests.
- `redeven:internal/ai/threadstore/side_threads_test.go` - Membership, rollback and restart checks.
- `redeven:internal/ai/side_thread_recovery_test.go` - First-send replay, publication, maintenance and scoped event checks.
- `redeven:internal/codeapp/appserver/side_turn_test.go` - Parent edits, transport authorization, rollout and exact-scope deletion.
