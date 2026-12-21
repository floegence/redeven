---
type: Integration Contract
title: Redi canonical thread queries
tags: [flower, floret, tools, authorization, queries]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redi exposes three read-only tools. `thread_query` finds readable conversations and ordered records, `content_read` pages a byte range and `tool_output_search` searches one retained output. Saved references identify content without granting access to it.

# Contract

## Find, browse, read
`thread_query` lists `threads` by recent update. Literal case-insensitive `title` fragments apply only to lists. `thread_id` selects one thread, required for chronological `messages`/`tool_calls`. Page 50 (max 200). Keep inputs with `next_cursor`. Access arguments/results only via authorized `read`. Omit reasoning, secrets and private provider state. No custom sort, nested filters, content search, time/role/tool/status filters, grouping or aggregation.

# Boundaries

## Retained tool sources
Pass `source` and UTF-8 aligned [`start_byte`, `end_byte`) to `content_read`. Strip optional `description` before decoding. Return contiguous `text` ≤8,000 bytes and full `next_read` or null. Previews mark gaps, hits supply ranges. Distinguish range end, source completeness, preview loss and execution.

`tool_output_search` matches one case-sensitive literal (1–256 UTF-8 bytes) per ref. Return 20 hits (max 32), scan ≤1 MiB/call. Resume at returned offset.

## Authorization owner
Recheck session read, user, endpoint, namespace, canvas/automation limits and thread membership per page/read. Inputs and `thread_` grant nothing. Restart on scope change. [Side runs](flower-thread-fork-coordination.md#parent-scoped-membership) query themselves only.

## Historical results and presentation
Keep previews across restart/expiry. Render historical aggregates without `threads.aggregate`. Activity shows intent. [Expanded reads](../../internal/ai/thread_tool_preview.go) distinguish command/tool output from history. Resolve commands by exact authorized host work/call. Missing provenance preserves paging. Never infer paths.

## Storage and execution
Page ordered thread metadata through public Floret APIs. Read bodies on demand. Floret owns locators/indexes. No SQL, reconstruction, product indexes or exposed compatibility filters.

# Evidence

- [Adapter](../../internal/ai/thread_query_tools.go), [readers](../../internal/ai/tool_output_read.go), [retention](../../internal/ai/tool_output_retention_integration_test.go) and [live checks](../../internal/ai/content_read_qualification_test.go).
- [Provider](../../internal/ai/tool_evidence_integration_test.go) verifies search and byte-range recovery of omitted UTF-8.
- [Browsing](../../internal/ai/thread_query_tools_test.go), [scope/cursors](../../internal/ai/thread_reference_query_test.go) and [dependency gate](../../scripts/check_floret_dependency_boundary.sh).
