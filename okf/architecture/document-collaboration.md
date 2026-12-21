---
type: Product Architecture
title: Docs collaboration, discussions and member roles
tags: [documents, collaboration, permissions, storage]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

The Environment Runtime owns [Docs](documents.md) access, versions and discussions, plus in-memory presence. Desktop and browser own drafts. Comments stay outside Redi conversations, model input and exports. The Runtime resolves access at the current grant and limits history by membership.

# Contract

## Access

Require Environment read and same namespace, write for changes including cursors, execute for Redi. Viewers read discussions. Commenters post and manage their own threads. Editors manage all and restore. Owners manage roles and archive. Store one five-minute invitation digest. Consume codes atomically from request bodies.

Owners GET `/:id/members` and PUT exact grant and role or `remove`. Rotate grants and invalidate invites without resetting history. Show versions and threads from join revision inclusive. Retain departed users' comments. Removal clears placement, aliases and chat links. Edit loss clears writing, proposals and joint reviews. Archive or bulk revoke removes grants and invites. Schema v5 preserves cutoffs and expiry, maps edit flags to roles and starts merge floors at head.

## Editing

PUT `live` binds grant and revision. Autosave after 800 ms idle or 5 s, with peers 210 or 750 ms. Reread conflicts. Isolated Yjs branches reconcile bounded Unicode edits against acknowledged Markdown, deduplicating equals and ordering acknowledged insertions first. Persist only Markdown. Restore, archive, accepted reviews and non-live writes fence merges. Compare, discard or copy for competing titles or replacements, uncertain outcomes, changed grants, fences or exhausted budgets. Clear on revoke. Defer during IME or publication. Map source selections or update clean Milkdown outside undo.

## Online sessions

GET `/:id/events/:client` combines private hints and presence. Renew every 12 s, expire after 35 s or close. Check grants. Hide client IDs and principals. PUT `/:id/name` sets actor alias per document. POST `/:id/cursor` shares acknowledged UTF-16 ranges or [cells](sheets.md#shared-grid-and-charts) per tab without text or revisions. Suppress dirty, conflicting or stale positions. Clear text cursors on blur.

## Discussions

POST `/:id/comments` verifies access, revision and quote at exact byte offset or tab UUID and A1. Map rendered text through remark positions excluding syntax and hidden links. Quotes and messages allow 4,096 bytes each. Confirm retries only for the same author's committed thread message. Move anchors atomically via unchanged edges or unique quotes. Keep detached threads. GET roots with first messages. Page replies by 50. Require thread version and reopen before replying.

# Boundaries

[Teams](document-teams.md) owns inheritance and notifications.

# Evidence

[Store](../../internal/documents/collaboration_test.go), [merge](../../internal/envapp/ui_src/src/ui/docs/collaboration.test.ts), [anchors](../../internal/envapp/ui_src/src/ui/docs/textSurface.test.ts).
