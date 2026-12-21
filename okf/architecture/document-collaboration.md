---
type: Product Architecture
title: Docs collaboration, discussions and member roles
tags: [documents, collaboration, permissions, storage]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Environment Runtime owns [Docs](documents.md) grants, versions, discussions and transient presence. Clients own drafts. Exclude comments from Redi chats, model input and exports. Check current grant, namespace and Environment read. Changes including cursors require write, Redi execute.

# Contract

## Access

Viewers read discussions. Commenters manage their threads. Editors manage all and restore. Owners manage roles and archive. Keep one five-minute invite digest. Consume body codes atomically.

Owners GET `/:id/members` and PUT grant plus role or `remove`. Rotate grants, void invites, show history from join revision. Removal keeps comments but clears placement, aliases and chat links. Edit loss clears writing, proposals and joint reviews. Archive/bulk revoke clears grants/invites. v5 keeps cutoffs/expiry, maps flags to roles and sets merge floors at head.

## Editing

PUT `live` binds grant/revision. Autosave at 800 ms idle or 5 s (peers 210/750 ms). Reread conflicts. Isolated Yjs merges bounded Unicode edits against confirmed Markdown, deduplicating equals and ordering confirmed inserts first. Persist Markdown only. Restore, archive, accepted reviews and non-live writes fence merges. Compare/discard/copy on competing titles/replacements, uncertainty, grant change, fence or budget exhaustion. Clear on revoke. Defer during IME/publication. Map source selections or refresh clean Milkdown outside undo.

## Online sessions

GET `/:id/events/:client` combines private hints and presence. Check grants. Renew every 12 s, expire at 35 s or close. Hide IDs/principals. PUT `/:id/name` sets document alias. POST `/:id/cursor` shares confirmed UTF-16 ranges or [cells](sheets.md#shared-grid-and-charts) per tab without text/revisions. Hide dirty, conflicting or stale positions. Clear text cursors on blur.

## Discussions

POST `/:id/comments` verifies access, revision and quote by byte offset or tab UUID/A1. Map remark positions excluding syntax/hidden links. Cap quotes/messages at 4,096 bytes each. Confirm only same-author committed retries within thread. Move anchors atomically via unchanged edges or unique quotes. Keep detached threads. GET roots with first messages. Page 50 replies. Require version and reopen to reply.

# Boundaries

[Teams](document-teams.md) owns inheritance and notifications.

# Evidence

[Store](../../internal/documents/collaboration_test.go), [merge](../../internal/envapp/ui_src/src/ui/docs/collaboration.test.ts), [anchors](../../internal/envapp/ui_src/src/ui/docs/textSurface.test.ts).
