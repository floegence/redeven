---
type: Integration Contract
title: Flower canonical thread queries
tags: [flower, floret, tools, authorization, queries]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Flower exposes three read-only tools, not Floret's full query API: `thread_query` finds readable conversations and ordered records, `content_read` pages a supplied byte range, and `tool_output_search` searches one retained output. A saved reference identifies content but never grants access to it.

# Contract

## Find, browse, read
`thread_query` defaults to `threads` by recent update. Only listings allow literal case-insensitive `title` fragments. `thread_id` selects one thread and is mandatory for chronological `messages`/`tool_calls`. Default 50, max 200. Keep inputs with `next_cursor`. Read arguments/results via authorized field `read` only. Exclude reasoning, secrets and private provider state. Reject custom sort, nested filters, content search, time/role/tool/status predicates, grouping and aggregation.

# Boundaries

## Retained tool sources
When previews fall short, pass `source` and UTF-8 aligned [`start_byte`, `end_byte`) to `content_read`. Strip optional purpose/file `description` before range decoding. Return contiguous `text` ≤8,000 bytes and full `next_read` or null. Previews identify gaps and hits supply ranges. Range end, source completeness, preview loss and execution are independent.

`tool_output_search` matches a case-sensitive literal (1–256 UTF-8 bytes) within one reference, never across threads. Default 20/max 32 hits, scan ≤1 MiB per call; continue at the returned offset.

## Authorization owner
Recheck session read, user, endpoint, namespace, canvas/automation restrictions and exact thread membership on each page/read. Inputs, `thread_` prefix and refs grant nothing. Restart queries on scope change. [Side runs](flower-thread-fork-coordination.md#parent-scoped-membership) can query themselves only.

## Historical results and presentation
Retain previews beyond restart/ref expiry. Render historical aggregates without registering `threads.aggregate`. Activity snapshots show intent only. Explicit [expanded reads](../../internal/ai/thread_tool_preview.go) distinguish command output, tool output and conversation history. Resolve commands via exact authorized thread host work/tool call. Missing provenance preserves page access. Never infer paths from text.

## Storage and execution
Page ordered metadata per thread via public Floret APIs. Read bodies on demand. Floret owns locators/indexes. No SQL, reconstruction, product indexing or exposure of upstream compatibility filters.

# Evidence

- [Tool contract and adapter](../../internal/ai/thread_query_tools.go).
- [Retained readers](../../internal/ai/tool_output_read.go) and
  [public-runtime acceptance](../../internal/ai/tool_output_retention_integration_test.go).
- [Provider-boundary acceptance](../../internal/ai/tool_evidence_integration_test.go)
  executes an advertised `tool_output_search`, reads its matched byte range with
  `content_read`, and verifies the previously omitted UTF-8 source at the model.
- [Opt-in live model acceptance](../../internal/ai/content_read_qualification_test.go).
- [Browsing validation](../../internal/ai/thread_query_tools_test.go) and
  [scope/cursor tests](../../internal/ai/thread_reference_query_test.go).
  [dependency boundary gate](../../scripts/check_floret_dependency_boundary.sh).
