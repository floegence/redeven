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
`thread_query` defaults to recently updated `threads` first. Only a thread listing accepts a literal case-insensitive `title` fragment; `thread_id` selects an exact conversation. Chronological `messages`/`tool_calls` require one thread ID. Limit 50 by default, max 200; continue with `next_cursor` and unchanged input. Read arguments/results only through authorized field `read` objects. Exclude reasoning, secrets and private provider state. Reject unsupported inputs, including sort keys, nested filters, body/argument/result search, time/role/tool/status predicates, grouping and aggregation.

# Boundaries

## Retained tool sources
Use `content_read` only for insufficient previews. Copy `source`, inclusive `start_byte` and exclusive `end_byte` at UTF-8 rune boundaries. An optional user-facing `description` names the purpose and known file. Strip it before decoding the range. Return continuous `text` (≤8,000 bytes) and a complete `next_read` or null. Head/tail previews identify the retained gap and hits provide context ranges. End of range, source completeness, preview omission and execution are independent.

`tool_output_search` matches a case-sensitive literal (1–256 UTF-8 bytes) within one reference, never across threads. Default 20/max 32 hits, scan ≤1 MiB per call; continue at the returned offset.

## Authorization owner
All three tools use explicit membership, not the `thread_` prefix. Rebuild readable scope from session read permission, user, endpoint and namespace on every page/read, including canvas/automation restrictions. Check exact reference-thread membership; params and refs grant nothing. Changed scope invalidates frozen cursors; start a new query. [Side runs](flower-thread-fork-coordination.md#parent-scoped-membership) can query themselves, not current parent history.

## Historical results and presentation
Saved previews survive restart/ref expiry. Historical aggregate rendering serves immutable exchanges only; `threads.aggregate` has no registration or dispatch. Show intent and explicitly opened bounded previews, never private query contents in Activity snapshots.

Activity distinguishes saved command output, tool output and conversation history. [Expanded reads](../../internal/ai/thread_tool_preview.go) show the saved page and can identify the original command through the same authorized thread’s exact host work and tool call. Missing provenance leaves the page readable. Never infer file paths from output text.

## Storage and execution
Use public Floret APIs, never SQL or reconstructed records. Canonical storage owns source locators/metadata. Browse one thread's ordered metadata; read full content on demand. No product full-text index, startup or background indexing. Upstream compatibility filters/index declarations are not model capabilities.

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
