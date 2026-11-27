---
type: AI Persistence Contract
title: Flower thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Floret owns canonical Fork and deletion; Redeven authorizes endpoint scope and coordinates product settings, read state and file claims. Convergence uses typed canonical outcomes without a saga, compensating deletion or cross-database atomicity claim.

# Contract

## Fork
`ForkThreadWithOptions` validates RWX access, the source ThreadID, endpoint identity, and a stable `client_request_id`. The shared endpoint/thread authority boundary must find a live product settings row for that exact endpoint before any Floret call.

An optional `source_item_id` selects a committed assistant answer on the active path. Floret retains that answer and its preceding history while excluding later items. Answer-level Fork supplies this anchor; thread-list Fork omits it and retains the current full path. Invalid or uncommitted anchors fail explicitly.

Reachability follows that message selection. For each reachable, still-growing output, Floret freezes exactly the bytes visible in the same Fork snapshot. An already frozen reference retains its exact bound, including on a second Fork. The destination owns its retained bodies and artifacts independently: source appends and deletion cannot change them. Fork neither copies a live SQLite file nor transfers execution authority, pending approvals or provider continuation state.

A plugin creation draft owns one conversation and does not offer Fork. Reject either kind of Fork on a draft before canonical mutation. Plugin-managed conversations with their own Fork contract remain distinct.

Under the source file gate, use Floret's read-only exact request lookup. For a new request reject busy processes and stage the working files before creating any canonical destination. A replay keeps admitted edits; an interrupted publication can finish for the same request. A storage failure after canonical creation still requires reconciliation, not compensating deletion.

Detail recovery retains the created destination and retries loading only.

## Parent-scoped membership
The product catalog stores a side conversation's immutable `side_of_thread_id` separately from SubAgent `parent_thread_id` and canonical fork origin. A side row must name a root in the same endpoint and namespace. Its parent cannot be removed from the catalog while that row remains. The v17 to v18 migration leaves all existing memberships unchanged.

Root navigation, pinning, global query membership and ordinary settings reads exclude side rows. A parent-authorized caller binds the exact endpoint, namespace, parent and child before using scoped settings. Resource claims and membership commit together. Neither a claim nor a catalog row is proof of an accepted first turn.

The v19 catalog binds side membership to the initiating user, independent of connection, read state or transient execution-authority retention. Unattributed v18 rows remain hidden unless the product can prove their owner using the canonical first-send key and matching durable execution record. No schema migration infers membership or ownership from transcript text.

`StartSideTurn` serializes first submission with parent deletion. Its `side1-` identity hashes `flower.side-turn.v1`, nonce, parent, storage generation, exact question, upload staging scope, passage count, each passage (item ID, SHA-256 of its source text, lowercase `true` or `false` for confirmed snapshot reuse, label, exact selected text), attachment count and each attachment ID in order. Fields use UTF-8 with unsigned 64-bit big-endian byte lengths; counts are decimal strings. The upload capability is a header, not part of the body or hash. Fork and send use distinct keys derived from the validated identity. Changed fields conflict; an exact retry resolves the original destination rather than a new parent leaf.

A new side fork checks saved passage versions under the parent edit lock. `SIDE_PASSAGE_CHANGED` identifies one zero-based index in the frozen request. Confirming that passage never confirms adjacent or newly appended passages. The original workspace copy is staged before Fork with request-bound provenance. An interrupted publication retains the matching staged or renamed copy as long as that canonical destination exists; replay never reconstructs missing files from the later parent workspace.

Explicit first-turn uploads use a staging scope targeting `side-draft:{parent}:{nonce}`. Before creating a fork, validate the exact scope capability, upload ownership, order and turn limits. Admission claims the files for the child, never the parent. The staging claim survives the interval before canonical acceptance; release it on receipt. An accepted retry does not reopen staging. Continuations use a staging scope targeting the child and submit through its parent. Desktop binds staging and multipart transfer to the same Runtime incarnation as the side command.

Ordinary thread projections declare `persistent_side_threads: create|existing_only`; a missing or unrecognized declaration enables neither UI. `ai.side_thread_creation_enabled` opts an Environment into new forks. Disabling it does not block an exact fork replay, child continuations, reads or deletion. Transport availability is not a capability or authorization. Clients still check mutation permission and the server checks it independently.

The parent list pages its indexed settings candidates, checks immutable reference fork origin and reads the corresponding canonical first send before exposing a destination. A missing send means the unpublished destination remains eligible for replay only. An old root deletion command never silently deletes a side conversation, including a reference destination not yet registered in the catalog. Ordinary orphan maintenance does not adopt or delete these destinations.

Runtime routing distinguishes user side membership from SubAgent execution ownership. Only the matching authorized side subscription receives its events. A side run's conversation query scope contains its own thread, not the latest history of its parent. Cold preparation checks persisted execution identity against the destination catalog before recovering access.

Session RPC exposes the same parent-scoped catalog and bounded history (`listSideThreads`, `openSideThread`) to readers. Starting, sending, stopping and deleting require full access. No method treats a child ID as a grant. First submission returns the same admission receipt as HTTP. A typed passage conflict (RPC `601601`, decimal passage index) or creation-disabled rejection (`601602`) is distinct from an indeterminate command outcome. For staged uploads use authenticated HTTP; never include the upload capability in RPC JSON. Env browser diagnostics exclude these RPC calls and parent-scoped side URLs from live debug capture.

`GET threads/{parent}/side/{child}/stream` opens an independent Flower stream. Registration rechecks membership under the family lock. The baseline contains the child summary and the viewer's read state; the child history endpoint binds its own reading revision to that observer. Removing a child retires its subscribers and queued data. Each reconnect requires fresh authorization. Desktop side requests name the running environment and its startup timestamp; a retained panel cannot boot or follow a replacement Runtime.

## Deletion
The service first reads endpoint-scoped Redeven product settings.

Canonical deletion runs before product cleanup.

A parent with side members rejects legacy deletion, including force. A full-access review at `threads/{parent}/side/deletion` returns a count and scope digest covering the generation, principal, parent and exact sorted child IDs (including attributable unpublished forks). Commit rechecks that set under the family lock. Changes require a new review before any deletion. Children are deleted first; a cleanup failure preserves the parent and does not roll back previously deleted members. Review the remaining scope before confirming again. Single-child deletion uses the exact authorized parent and never cascades to its siblings.

Flower sends `force=true` after destructive confirmation, retires the local cache entry only after HTTP success, and has no pending, committed, failed, operation-id, or durable-intent UI state.

# Boundaries

Redeven never stores a fork saga, source/destination turn or run identity mapping, Floret fork result, canonical title, or Agent lifecycle snapshot. Product adoption cannot authorize a foreign source, choose a different destination, reconstruct canonical content, or compensate by deleting a valid Floret destination.

Redeven never opens or edits Floret tables, never restores a deleted canonical thread, never reports asynchronous deletion progress, and never fabricates an atomic transaction across the two owners. Retry convergence is based only on typed Floret deletion/not-found errors and the current Redeven catalog row, not error text, polling, or a recovery projection.

# Evidence

- `redeven:internal/ai/threads.go` - Source.
- `redeven:internal/ai/threadstore/orphan_adoption_test.go` - Tests.
- `redeven:internal/ai/threadstore/side_threads_test.go` - Membership, rollback and restart checks.
- `redeven:internal/ai/side_thread_recovery_test.go` - First-send replay, publication, maintenance and scoped event checks.
- `redeven:internal/codeapp/appserver/side_turn_test.go` - Parent edits, transport authorization, rollout and exact-scope deletion.
