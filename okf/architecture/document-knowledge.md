---
type: Product Architecture
title: Docs search, document links and multi-document review
tags: [documents, search, permissions, redi]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Docs searches saved content, connects documents by stable ID and lets a user read or revise a chosen set with Redi. [Docs](documents.md) owns access, storage, revision history and synchronization. All routes below use the same authenticated session, identity fence and private responses.

# Contract

## Search and connections

Schema v4 projects heads. Update search and deduplicated outgoing links with every revision, including restore and archive. Parse CommonMark/GFM text, code and labels. Collapse whitespace, excluding destinations and image data.

POST `/search` takes 160 literal Unicode characters, filter and offset. Match lowercased titles before bodies. Order by visit in Recent, otherwise modification. Return up to 40 readable hits with bounded snippets. Require explicit archive filter. Cancel superseded searches. Highlight DOM ranges outside Milkdown history. Chat pages 12 active results as untrusted input.

Both editors insert `[label](#docs/<uuid>)` via @. Shared labels survive renames. GET `/:id/links` checks both directions in one snapshot. Return only active readable endpoints with current titles. Flush before following. Treat missing and restricted targets alike.

## Multi-document Redi

Require live read, write, execute and edit membership on primary. POST `/:id/joint` names 2–5 distinct sources in order with revisions and explicit edit flags (default view). Resolve saved titles and Markdown up to 96 KiB. Never follow links or include chats. Use [Redi](documents.md#redi) outside transactions with untrusted ordinal inputs. Require complete text or exactly one indexed replacement per edit target. Validate before and after generation and when staging.

GET resumes one private result per actor and primary. Require its ID for replacement or DELETE. Replace only on success. Invalidate on source change or access loss. Notify privately. Keep checkboxes local.

PUT checks result ID and all dependencies including read-only sources. Rebuild [selected changes](documents.md#selective-review) from stored plans. Reject unknown targets, invalid order and empty edits. Atomically publish one version per changed target, update indexes and consume the result. Notify affected readers after commit.

# Boundaries

Links grant no access. Each destination retains its own readership.

# Evidence

[Projection](../../internal/documents/knowledge_test.go), [joint transactions](../../internal/documents/joint_test.go), [UI](../../internal/envapp/ui_src/src/ui/docs/knowledge.test.ts).
