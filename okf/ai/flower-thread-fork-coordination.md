---
type: AI Persistence Contract
title: Redi thread Fork and deletion coordination
tags: [ai, threads, persistence, floret]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Floret commits Fork and deletion separately from Redeven access, settings, read state and file claims. Only the initiator sees side conversations, under their parent after first canonical send. Retain ownership until local cleanup succeeds to allow recovery.

# Contract

## Fork

`ForkThreadWithOptions` needs RWX, source ID/endpoint, request ID and live settings. Cut at committed active-path assistant `source_item_id` or take full listed path. Reject invalid anchors and single-chat plugin drafts. Plugins own managed Fork.

Freeze reachable output at its byte bound across re-fork, append and deletion. Exclude live DBs, execution, approvals and provider continuations. Only effects need a file lease alongside admission, so Fork can run during model waits. Under source gate look up request, reject busy processes and stage new destinations. Replay preserves edits. Reconcile in place. Retry detail separately.

## Parent-scoped membership

After 17→18→19 root/workspace migrations, 19→20 binds immutable `side_of_thread_id` in parent storage, blocking removal. Distinguish Fork origin from SubAgent `parent_thread_id`. 20→21 verifies `side_user_public_id`. Recover legacy creators only by exact first send and matching durable execution.

Commit claims with creator, transport/storage domains, parent and child. Hide from roots, pins, settings and global queries. Page indexed parent candidates. Before first send permit only exact replay. Then expose exact reference forks. Never adopt/delete unregistered sides as orphans.

Serialize `StartSideTurn` with family deletion. Hash UTF-8 fields prefixed by uint64 big-endian byte lengths. Missing/false `context_only` uses `flower.side-turn.v1` (`side1-`). True uses `flower.side-turn.v2`, `context_only` (`side2-`). Append nonce, parent, storage generation, exact question, staging scope, decimal passage count, each (item ID, full source SHA-256, `true`/`false` reuse, label, selection), decimal file count and ordered attachment IDs. Use lowercase SHA-256 hex and distinct Fork/Send keys. Keep capability in headers. Changed fields conflict.

Look up exact Fork under family and parent edit locks. Before new Fork verify passages (`SIDE_PASSAGE_CHANGED` requires consent by zero-based index), ordered uploads, owner, capability, `side-draft:{parent}:{nonce}` and limits. Replay original staged/published destination, creator, request and mode even during file activity. Claim child uploads through admission. Receipt releases staging. Accepted replay skips staging. Continue via parent. Pin Desktop multipart, staging and command to one Runtime incarnation.

Ordinary threads advertise `persistent_side_threads: create|existing_only`. Desktop/Env need `create` and `side_context_only: true`. Send `context_only: true` and fetch [files](flower-task-files.md#fork-and-recovery) on demand. Retain copy for older clients and replay. Both capture first-send history including committed tools without later updates or live processes. `ai.side_thread_creation_enabled` defaults on only in Dev Desktop. Off permits replay/read/continue/delete. Require client and server mutation permission. Scope events/history to authorized children. Verify destination execution on recovery. No SubAgent authority.

RPC list/bounded open need Read. Start/send/stop/delete need full access. Stop by turn/run/request. Match first Send to HTTP receipts. `601601` reports changed index, `601602` disabled creation. Before new copy Fork immediately reject held file gate/unreaped process (`601604` / HTTP 409 `SIDE_PARENT_WORKSPACE_BUSY`). Staging failures use `601603` / HTTP 409 `SIDE_WORKING_FILES_NOT_PREPARED`. Both restore editable text, passages and files. Freeze exact command on uncertainty. Authenticate HTTP uploads. Exclude side URLs/RPCs from debug capture.

`GET threads/{parent}/side/{child}/stream` verifies membership under family lock. Return child summary/viewer watermark. Bind `reading_tail` to observer revision. Reauthorize all page, locate, detail, body and Activity reads and reconnects against parent/child. Pin tool details to reading generation/row revision. Controls require live writes. Parent lease bounds observation. Removal retires observer/queue. Desktop binds environment/start time.

Refresh authorized page one on open, revisit, first-send ACK and delete result. Fence by parent/host/latest generation. Preserve rows on failure. Receipt may show one pending row until exact child appears. Never persist rows or resend for visibility.

Require full access and creator/parent/child membership for private [`message-edit`](../ui/flower-message-editing.md) preparation, versions and replacement. Floret checks input/revision. Read scoped `turn-error`. With same checks `POST retry` pins failed turn/run and `POST resume` observed child turn/run/settings revision. Retry uncertain sends by frozen receipt.

## Deletion

Check endpoint settings. Force reserves Fork gate immediately. Floret Delete fences, cancels and joins without Stop. Drain file users. Side members block even forced legacy deletes. Full-access `threads/{parent}/side/deletion` reviews count and digest over generation, principal, parent and sorted IDs including attributable unpublished forks. Recheck under lock. Reconfirm changes and `force=true`. Delete children first. Retain parent on failure. During synchronous DELETE mark only the closing child. Keep siblings usable. No operation ID/progress API.

After HTTP success suppress ID until canonical absence. Refresh conflicting pages explicitly. On uncertainty read authorized pages from page one to exhaustion. Remaining cursors leave absence unconfirmed. Presence or read failure requires user decision. Never replay DELETE automatically.

# Boundaries

No saga, turn/run map, saved Fork result, canonical title, Agent snapshot, private tables or resurrection. Adoption cannot transfer authority, retarget or rebuild history. Reconcile only typed deleted/not-found and current catalog.

# Evidence

- `redeven:internal/ai/threads.go`
- `redeven:internal/ai/threadstore/orphan_adoption_test.go`
- `redeven:internal/ai/threadstore/side_threads_test.go`
- `redeven:internal/ai/side_thread_recovery_test.go`
- `redeven:internal/codeapp/appserver/side_turn_test.go`
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx`
