---
type: AI Persistence Contract
title: Redi thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Floret owns Fork and deletion. Redeven owns access, settings, read state and file claims. The stores commit separately. Only the initiating user sees a side conversation, under its parent and after its first canonical send. Keep ownership until local cleanup succeeds so failures remain recoverable.

# Contract

## Fork

`ForkThreadWithOptions` requires RWX, source ID/endpoint, request ID and live settings. Cut at a committed active-path assistant `source_item_id` or take the whole path from the list. Reject invalid anchors and single-chat plugin drafts. Plugins own managed Fork.

Floret freezes reachable output to its byte bound through re-fork, append and source deletion. Exclude live DBs, execution, approvals and provider continuations. Only effects need a file lease alongside execution admission, permitting Fork during model waits. Under the source file gate, ordinary Fork looks up the request, rejects busy processes and stages new destinations. Replay preserves edits. Reconcile storage in place and retry detail separately.

## Parent-scoped membership

After root/workspace migrations 17→18→19, 19→20 binds immutable `side_of_thread_id` in parent storage, blocking removal. Keep Fork origin distinct from SubAgent `parent_thread_id`. 20→21 records verified `side_user_public_id`. Recover legacy creators only by exact first send and matching durable execution.

Hide side rows from roots, pins, ordinary settings and global queries. Bind creator, transport/storage domains, parent and child. Commit membership and claims together. Page indexed parent candidates. Expose exact reference forks after first send. Before send allow only exact replay. Exclude unregistered side forks from orphan adoption/deletion.

Serialize `StartSideTurn` with family deletion. Prefix UTF-8 fields with uint64 big-endian byte lengths. An omitted or false `context_only` keeps the copy protocol (`flower.side-turn.v1`, digest prefix `side1-`). True starts the hash with two fields `flower.side-turn.v2` and `context_only`, with prefix `side2-`. Append nonce, parent, storage generation, exact question, staging scope, decimal passage count, each (item ID, full source-text SHA-256, `true`/`false` reuse, label, selection), decimal file count and ordered attachment IDs. Use lowercase SHA-256 hex. Derive separate Fork/Send keys. Keep capability in headers. Changed fields conflict. Replay targets the original destination.

Under family and parent edit locks look up exact Fork. For new requests verify passages (`SIDE_PASSAGE_CHANGED` needs consent by zero-based index), ordered uploads, owner, capability, `side-draft:{parent}:{nonce}` and limits before Fork. Replay uses staged/published destination, creator, request and mode even during file activity. Claim uploads for child through admission. Receipt releases staging, accepted replay skips it. Continue via parent. Pin Desktop multipart, staging and command to one Runtime incarnation.

Ordinary threads expose `persistent_side_threads: create|existing_only`. Desktop and Env App require `create` and `side_context_only: true` for new conversations. Send `context_only: true` and retrieve [individual files](flower-task-files.md#fork-and-recovery) only on demand. Retain the copy protocol for older clients and exact replay. Both modes reference first-send history including committed tools, excluding later parent updates and live processes. `ai.side_thread_creation_enabled` defaults on only in Dev Desktop. Off permits replay, read, continuation and delete. Require both client/server permission for mutations. Only authorized children receive events and query their history. Recovery verifies destination execution. No SubAgent authority.

RPC: scoped list/bounded open need Read. Start/send/stop/delete need full access. Stop exact turn/run/request. First Send matches HTTP receipts. `601601` identifies changed index, `601602` rejects disabled creation. After exact-key absence and before Fork, a copy immediately rejects a held file gate or unreaped process with `601604` / HTTP 409 `SIDE_PARENT_WORKSPACE_BUSY`. Staging failures use `601603` / HTTP 409 `SIDE_WORKING_FILES_NOT_PREPARED`. Both restore editable text, passages and files. Unknown outcomes retain the exact frozen command for retry. Upload over authenticated HTTP. Omit side URLs/RPCs from debug capture.

`GET threads/{parent}/side/{child}/stream` checks membership under family lock. Return child summary and viewer watermark. Bind `reading_tail` to observer revision. Reauthorize page/locate/details/body and activity structure/value/field reads against the same parent and child. Published tool details pin the reading generation and row revision. Controls require live writes. Parent lease bounds observation. Removal retires observer and queue. Reauthorize on reconnect. Desktop binds environment/start time.

Refresh authorized list page one on open, revisit, first-send ACK and delete result. Fence by parent, host and latest request generation. Preserve rows on failure. A first-send receipt may show one transient pending row until its exact child appears. Never persist rows or resend for visibility.

Private `message-edit` preparation, versions and replacement require full access and creator/parent/child membership. Floret verifies input and revision. See [message editing](../ui/flower-message-editing.md). Read retained failures via scoped `turn-error`. Full-access `POST retry` pins failed turn/run. `POST resume` checks the same membership and access with observed child turn/run/settings revision. Retry uncertain sends by frozen receipt.

## Deletion

Check endpoint settings. Force reserves the fork gate immediately. Floret Delete fences, cancels and joins without Stop. Drain file users. Side members block legacy deletion even with force. Full-access `threads/{parent}/side/deletion` reviews count and digest over generation, principal, parent and sorted IDs including attributable unpublished forks. Recheck under lock and reconfirm changes. Delete children first, retaining parent on failure for review. Confirm `force=true`. While synchronous DELETE waits for child shutdown, show only that child as deleting and keep siblings usable. No operation ID or progress API.

On HTTP success suppress that ID until canonical absence. A fresh conflicting page warrants explicit refresh. After uncertain DELETE read authorized pages from page one. Only exhaustion proves absence. Keep the result unconfirmed while a cursor remains. Presence or read failure requires explicit user decision before retry. Never replay DELETE automatically.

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
