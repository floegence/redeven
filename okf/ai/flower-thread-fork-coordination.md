---
type: AI Persistence Contract
title: Flower thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Floret owns Fork and deletion. Redeven owns access, settings, read state and file claims. The stores commit separately. Only the initiating user sees a side conversation, under its parent and after its first canonical send. Keep ownership until local cleanup succeeds so failures remain recoverable.

# Contract

## Fork
`ForkThreadWithOptions` requires RWX, valid source ThreadID, endpoint, stable `client_request_id` and matching live settings. Answer Fork anchors `source_item_id` at a committed assistant answer on the active path and includes history through that answer. List Fork takes the full path. Reject invalid anchors and both Forks on single-conversation plugin creation drafts; plugin-managed Fork is separate.

Reachability follows that message selection. For each reachable, still-growing output, Floret freezes exactly the bytes visible in the same Fork snapshot. An already frozen reference retains its exact bound, including on a second Fork. The destination owns its retained bodies and artifacts independently: source appends and deletion cannot change them. Fork neither copies a live SQLite file nor transfers execution authority, pending approvals or provider continuation state.

Under the source file gate, look up the exact request read-only. New Forks reject busy processes and stage files before creation. Replay preserves edits and resumes publication. Reconcile storage failures without deleting the destination. Detail recovery retries only its load.

## Parent-scoped membership
The released v17→18 and v18→19 migrations establish root and workspace ownership. v19→20 adds immutable `side_of_thread_id` in the parent's storage endpoint and namespace. This membership prevents catalog removal of the parent. Fork origin and SubAgent `parent_thread_id` remain independent. v20→21 adds `side_user_public_id` from the verified personal owner. A legacy child becomes visible only when its exact canonical first send and matching durable execution establish its creator.

Exclude side rows from root navigation, pins, global queries and ordinary settings. Bind authorized endpoint, namespace, parent and child for scoped settings. Commit membership and resource claims together; neither proves first-send acceptance. Page indexed parent candidates; expose only those with matching immutable reference-fork origin and canonical first send. Missing send means replay only. Neither legacy root deletion nor orphan adoption/deletion may consume these forks, even before catalog registration.

`StartSideTurn` serializes first Send with parent deletion. Its key is `side1-` plus lowercase hex SHA-256 of the following UTF-8 fields, each prefixed by its uint64 big-endian byte length, in order: `flower.side-turn.v1`, nonce, parent, storage generation, exact question, staging scope, decimal passage count; per passage: item ID, source-text SHA-256, snapshot reuse (`true`/`false`), label, exact selection; decimal attachment count, then each ID in order. The upload capability is header-only, outside hash and body. Derive distinct Fork/Send keys; changed fields conflict, exact replay returns the original destination, not the current parent leaf.

For a new Fork, check saved passages under the parent edit lock. `SIDE_PASSAGE_CHANGED` names one zero-based index in the frozen request; confirmation covers only that passage. Stage the original workspace with request provenance before Fork. Retain its matching stage or renamed copy while the canonical destination exists; never reconstruct from later parent files.

For first-send uploads validate `side-draft:{parent}:{nonce}`, capability, ownership, order and turn limits before creating the fork. Claim for the child, not the parent. Keep staging until canonical acceptance and release on receipt; accepted replay does not reopen staging. Continuations stage for the child and submit via the parent. Desktop binds staging, multipart transfer and command to one Runtime incarnation.

Ordinary projections declare `persistent_side_threads: create|existing_only`; missing/unknown enables neither UI. `ai.side_thread_creation_enabled` opts into new forks only: disabling creation preserves exact replay, continuation, read and delete. Transport grants nothing; client and server independently check mutation permission.

Side membership grants no SubAgent authority. Route events only to the authorized child subscription. Side runs query themselves, not later parent history. Recovery verifies execution identity against the destination catalog. RPC reads use parent-scoped `listSideThreads` and bounded `openSideThread`. Start/send/stop/delete require full access; child ID grants nothing. Stop binds exact turn, run and client request IDs, never an implicit current run or subtree. First Send returns the same receipt as HTTP. RPC `601601` reports the decimal passage index; `601602` rejects creation. Neither is indeterminate. Upload via authenticated HTTP only. Exclude side RPCs and URLs from Env live debug capture.

`GET threads/{parent}/side/{child}/stream` registers under the family lock after rechecking membership. Its baseline carries the child's summary and viewer read state. Open `reading_tail` against this observer's revision. Page, locate, details and body reads bind creator, transport route, storage domain, parent and child. Controls also require current write access. A shared parent's live lease bounds the observation lifetime. Removal retires subscribers and queued data. Reconnect reauthorizes. Desktop binds the running environment and startup timestamp.

## Deletion
Check endpoint settings first. Force reserves the fork gate without waiting for active file users. Floret Delete fences, cancels and joins execution; no separate Stop. Drain local file users before product cleanup. With side members, reject legacy delete even with force. Full-access `threads/{parent}/side/deletion` returns count and digest of generation, principal, parent and sorted child IDs, including attributable unpublished forks. Recheck under the family lock; changes require fresh review. Delete children first. On failure keep the parent and review remaining members. Single-child deletion binds its parent and excludes siblings.

After confirmation send `force=true`; evict only on HTTP success. No operation ID, durable intent or asynchronous progress UI.

# Boundaries

No product saga, turn/run map, stored Fork result, canonical title or Agent lifecycle snapshot. Adoption cannot authorize foreign sources, change destinations or reconstruct history. Never access Floret tables or restore deleted threads. Retry deletion from typed deleted/not-found outcomes and the current catalog row, not error text, polling or projections.

# Evidence

- `redeven:internal/ai/threads.go` - Source.
- `redeven:internal/ai/threadstore/orphan_adoption_test.go` - Tests.
- `redeven:internal/ai/threadstore/side_threads_test.go` - Membership, rollback and restart checks.
- `redeven:internal/ai/side_thread_recovery_test.go` - First-send replay, publication, maintenance and scoped event checks.
- `redeven:internal/codeapp/appserver/side_turn_test.go` - Parent edits, transport authorization, rollout and exact-scope deletion.
