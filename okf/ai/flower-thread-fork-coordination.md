---
type: AI Persistence Contract
title: Flower thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns Fork and deletion. Redeven owns access, settings, read state and file claims. The stores commit separately. Only the initiating user sees a side conversation, under its parent and after its first canonical send. Keep ownership until local cleanup succeeds so failures remain recoverable.

# Contract

## Fork

`ForkThreadWithOptions` checks RWX, source ID/endpoint, request ID and live settings. Answer Fork ends at a committed assistant `source_item_id` on the active path. List Fork takes the whole path. Reject invalid anchors and single-conversation plugin drafts. Plugins own managed Fork.

Floret freezes reachable output at its byte bound through re-fork. Bodies/artifacts survive source append or deletion. Exclude live DBs, execution, approvals and provider continuations. Provider streams hold execution admission only. Effects also hold the working-file lease, so a Fork can snapshot the parent during a model wait. Ordinary Fork looks up its request under the source file gate and rejects busy processes. Stage every new destination before Fork. Replay preserves edits. Reconcile storage failures in place. Retry detail reads independently.

## Parent-scoped membership

17→18 and 18→19 establish root/workspace ownership. 19→20 binds immutable `side_of_thread_id` in parent storage and blocks parent removal. Distinguish Fork origin from SubAgent `parent_thread_id`. 20→21 records verified `side_user_public_id`. Legacy creator recovery requires exact first send and matching durable execution. Transport user alone proves nothing.

Hide side rows from roots, pins, ordinary settings and global queries. Bind creator, transport/storage domains, parent and child. Commit membership and claims together. Page indexed parent candidates. Expose exact reference forks after first send. Before send allow only exact replay. Exclude unregistered side forks from orphan adoption/deletion.

Serialize `StartSideTurn` with family deletion. Prefix UTF-8 fields with uint64 big-endian byte lengths. An omitted or false `context_only` keeps the copy protocol (`flower.side-turn.v1`, digest prefix `side1-`). True starts the hash with two fields `flower.side-turn.v2` and `context_only`, with prefix `side2-`. Append nonce, parent, storage generation, exact question, staging scope, decimal passage count, each (item ID, full source-text SHA-256, `true`/`false` reuse, label, selection), decimal file count and ordered attachment IDs. Use lowercase SHA-256 hex. Derive separate Fork/Send keys. Keep capability in headers. Changed fields conflict. Replay targets the original destination.

Look up the exact Fork under the family and parent edit locks. Check passages on new requests. `SIDE_PASSAGE_CHANGED` requires consent for its zero-based index. Preserve the staged or published workspace with creator, request and mode. Replay uses this destination even during parent or child file activity. Verify ordered uploads, ownership, capability, `side-draft:{parent}:{nonce}` and turn limits before Fork. Claim for child through admission. Receipt releases staging, accepted replay ignores it. Continue via parent. Bind Desktop multipart/staging/command to one Runtime incarnation.

Ordinary threads advertise `persistent_side_threads: create|existing_only`. Only `create` with `side_context_only: true` enables a fresh workspace in the UI. Both modes use Floret reference history at first send, including committed tool results. Later parent updates and live processes stay with the parent. `ai.side_thread_creation_enabled` defaults on only in Dev Desktop. False preserves replay, read, continuation and delete. Mutations require client and server permission. No SubAgent authority. Events target authorized child only. Runs query themselves, not later parent history; recovery checks destination execution identity.

RPC: scoped list/bounded open need Read. Start/send/stop/delete need full access. Stop exact turn/run/request. First Send matches HTTP receipts. `601601` identifies changed index, `601602` rejects disabled creation. After exact-key absence and before Fork, a copy immediately rejects a held file gate or unreaped process with `601604` / HTTP 409 `SIDE_PARENT_WORKSPACE_BUSY`. Staging failures use `601603` / HTTP 409 `SIDE_WORKING_FILES_NOT_PREPARED`. Both restore editable text, passages and files. Unknown outcomes retain the exact frozen command for retry. Upload over authenticated HTTP. Omit side URLs/RPCs from debug capture.

`GET threads/{parent}/side/{child}/stream` checks membership under family lock. Return child summary and viewer watermark. Bind `reading_tail` to observer revision. Reauthorize page/locate/details/body and activity structure/value/field reads against the same parent and child. Published tool details pin the reading generation and row revision. Controls require live writes. Parent lease bounds observation. Removal retires observer and queue. Reauthorize on reconnect. Desktop binds environment/start time.

The side list is a view of the authorized server membership, not a durable client cache. Refresh its first page when the list opens or is revisited, after an acknowledged first send, and after a delete result. Scope each read to its parent, host and latest request generation; discard late responses and keep the existing rows visible when refresh fails. A successful first-send receipt may produce one short-lived pending row keyed by its exact child ID while the list catches up. Replace it only when the authorized list returns that child. Never persist the presentation or retry the first send to make the row appear.

Private `message-edit` preparation, version reads and replacement require full access and exact creator/parent/child membership. Floret authorizes the target input and revision; a visible pencil is not edit authority. See [message editing](../ui/flower-message-editing.md).

The private reply details dialog reads its retained failure through scoped `turn-error`. Full-access `POST retry` pins the failed turn and run. `POST resume` requires the same membership and full access. The composer supplies the observed child’s turn, run and settings revision to ordinary execution recovery. An uncertain send retries its frozen receipt.

## Deletion

Check endpoint settings. Force reserves the fork gate immediately. Floret Delete fences/cancels/joins execution without a preliminary Stop. Drain file users before cleanup. Side members bar forced and ordinary legacy delete. Full-access `threads/{parent}/side/deletion` reviews count and digest of generation, principal, parent and sorted IDs including attributable unpublished forks. Recheck under lock. Reconfirm changed sets. Delete children first. On failure retain parent and review remainder. Single-child delete preserves siblings. Confirm `force=true`, evict on HTTP success. The synchronous DELETE has no server operation ID/progress contract; the UI presents the exact target as deleting while that request is pending, including the wait to stop a running child, without blocking sibling access.

After HTTP success, remove only the target child from the current view and temporarily suppress that ID from stale list snapshots until a canonical page confirms its absence. If a fresh page still contains a confirmed deletion, keep it out of the list and expose a synchronization conflict with explicit refresh. If DELETE or its transport result is uncertain, read the authorized list from its first page. Absence is conclusive only when the page has no continuation cursor; otherwise the result stays unconfirmed until explicit refresh or pagination reaches the target or the end. A present target or read failure remains unconfirmed and requires an explicit user decision before another delete attempt. Never replay DELETE automatically.

# Boundaries

No saga, turn/run map, saved Fork result, canonical title or Agent snapshot. Adoption cannot confer foreign authority, retarget or rebuild history. No private Floret tables or resurrection. Reconcile typed deleted/not-found and current catalog, never infer from prose, polling or projections.

# Evidence

- `redeven:internal/ai/threads.go`
- `redeven:internal/ai/threadstore/orphan_adoption_test.go`
- `redeven:internal/ai/threadstore/side_threads_test.go`
- `redeven:internal/ai/side_thread_recovery_test.go`
- `redeven:internal/codeapp/appserver/side_turn_test.go`
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx`
