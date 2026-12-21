---
type: Product Architecture
title: Docs search, document links and multi-document review
tags: [documents, search, permissions, redi]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Search and link saved [Docs](documents.md) by ID under the same authenticated session, identity fence and private responses. Schema v4 indexes heads and deduplicated outgoing links on every revision, restore and archive. Redi reviews only the sources the user selects.

# Contract

## Search and connections

Collapse whitespace in CommonMark/GFM text, code and labels. Exclude destinations and image data.

POST `/search` accepts 160 literal Unicode characters, filter and offset. Match lowercase titles before bodies. Sort Recent by visit, others by modification. Require explicit archive filter. Return ≤40 readable hits with bounded snippets. Cancel stale queries. Highlight DOM outside Milkdown history. Chat pages 12 untrusted active hits.

Both editors insert `[label](#docs/<uuid>)` via @. Keep labels across renames. GET `/:id/links` checks both directions in one snapshot. Return current titles of active readable endpoints only. Flush before navigation. Hide missing/restricted distinctions.

## Multi-document Redi

Require live read/write/execute and primary edit role. POST `/:id/joint` orders 2–5 distinct sources with revisions and edit flags (default view). Use saved titles/Markdown ≤96 KiB. Exclude chats and links beyond sources. Call [Redi](documents.md#redi) outside transactions with untrusted numbered inputs. Require full text or one indexed replacement per target. Validate before/after generation and staging.

GET resumes one private result per actor/primary. Replacement or DELETE needs its ID. Replace on success only. Invalidate on source change/access loss. Notify privately. Keep checkboxes local.

PUT verifies result ID and all dependencies including read-only sources. Rebuild [selected changes](documents.md#selective-review) from stored plans. Reject unknown targets, invalid order and empty edits. Atomically version each changed target, update indexes and consume result. Notify readers after commit.

# Boundaries

Links grant no access. Each destination retains its readership.

# Evidence

[Projection](../../internal/documents/knowledge_test.go), [joint transactions](../../internal/documents/joint_test.go), [UI](../../internal/envapp/ui_src/src/ui/docs/knowledge.test.ts).
