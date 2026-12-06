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

`ForkThreadWithOptions` checks RWX, source ID/endpoint, request ID and live settings. Answer Fork takes the active path through a committed assistant `source_item_id`; list Fork takes the whole path. Neither accepts invalid anchors or single-conversation plugin creation drafts. Plugin-managed Fork is separate.

Floret freezes each reachable growing output at its snapshot byte bound. Re-fork preserves that bound. The destination retains bodies/artifacts after source append or deletion, not live DB files, execution, approvals or provider continuations. Under the source file gate, look up the exact request. New Forks reject busy processes and stage before creation. Replay resumes publication without undoing edits. Reconcile storage failure without deleting the destination; detail failure retries only the read.

## Parent-scoped membership

Released migrations 17→18 and 18→19 establish root/workspace ownership. 19→20 adds immutable `side_of_thread_id` in parent storage and prevents catalog parent removal. Fork origin and SubAgent `parent_thread_id` are separate. 20→21 adds verified creator `side_user_public_id`; legacy recovery needs exact canonical first send and matching durable execution. Raw transport user is not proof of creator.

Exclude side rows from roots, pins, ordinary settings and global queries. Bind creator, transport and storage domains, parent and child. Commit membership with resource claims; neither proves acceptance. Page indexed parent candidates; expose only exact reference-fork origin plus first send. Without send, allow exact replay only. Ordinary orphan adoption and deletion cannot consume these forks, even before registration.

`StartSideTurn` serializes with family deletion. Prefix every UTF-8 field with its uint64 big-endian byte length. Hash in order: `flower.side-turn.v1`, nonce, parent, storage generation, exact question, staging scope, decimal passage count; each item ID, full source-text SHA-256, reuse (`true`/`false`), label, selection; decimal file count and each attachment ID. Public ID: `side1-` + lowercase SHA-256 hex. Derive separate Fork and Send keys. Capability is header-only. Changed fields conflict; exact replay uses original destination, never today's parent leaf.

New Fork: under parent edit lock check each saved passage; `SIDE_PASSAGE_CHANGED` identifies one zero-based index, not blanket consent. Stage original workspace with request provenance. Retain its stage or renamed copy while destination exists; never substitute later parent files. Verify ordered uploads, ownership, capability, `side-draft:{parent}:{nonce}` and turn limits before Fork. Claim for child. Retain staging through admission; receipt releases it, accepted replay ignores it. Continuation targets child via parent. Desktop binds multipart/staging/command to one Runtime incarnation.

`persistent_side_threads: create|existing_only` is an ordinary projection; missing/unknown enables neither. `ai.side_thread_creation_enabled` gates only new forks, not exact replay, read, continuation or delete. Each mutation requires client and server permission. No SubAgent authority. Events target authorized child only. Runs query themselves, not later parent history; recovery checks destination execution identity.

RPC: parent-scoped list/bounded open require Read; start/send/stop/delete require full access. Stop exact turn/run/request, never current/subtree. First Send returns HTTP-equivalent receipt. `601601` carries changed index, `601602` means creation disabled; neither is unknown. Upload only over authenticated HTTP. Exclude side URLs/RPCs from live debug capture.

`GET threads/{parent}/side/{child}/stream` rechecks membership under family lock. Baseline contains child summary and viewer watermark; bind `reading_tail` to observer revision. Page/locate/details/body reauthorize the scoped child; controls also require live writes. Shared-parent lease bounds observation. Removal retires observer and queued data; reconnect reauthorizes. Desktop binds environment and startup time.

## Deletion

Check endpoint settings. Force reserves fork gate without waiting for active file users. Floret Delete fences/cancels/joins execution; no preliminary Stop. Drain users before product cleanup. Side members bar legacy delete, even forced. Full-access `threads/{parent}/side/deletion` reviews count and digest of generation, principal, parent, sorted IDs including attributable unpublished forks. Recheck under lock. Changed set requires new review. Children first; on failure retain parent and review remainder. Single-child delete excludes siblings. Confirm then `force=true`; evict only on HTTP success, no operation ID or async progress.

# Boundaries

No saga, turn/run map, saved Fork result, canonical title or Agent snapshot. Adoption cannot confer foreign authority, retarget or rebuild history. No private Floret tables or resurrection. Reconcile typed deleted/not-found and current catalog, never infer from prose, polling or projections.

# Evidence

- `redeven:internal/ai/threads.go` - Source.
- `redeven:internal/ai/threadstore/orphan_adoption_test.go` - Tests.
- `redeven:internal/ai/threadstore/side_threads_test.go` - Membership, rollback and restart checks.
- `redeven:internal/ai/side_thread_recovery_test.go` - First-send replay, publication, maintenance and scoped event checks.
- `redeven:internal/codeapp/appserver/side_turn_test.go` - Parent edits, transport authorization, rollout and exact-scope deletion.
