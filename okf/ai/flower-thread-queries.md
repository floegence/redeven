---
type: Integration Contract
title: Flower canonical thread queries
tags: [flower, floret, tools, authorization, queries]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Flower exposes read-only conversation and source tools: `thread_query`,
`content_read`, and single-source `tool_output_search`. The tool contract
is intentionally smaller than Floret's published general query API.
`threads.aggregate` is not registered or dispatched.

# Contract

## Find, browse, read

- `thread_query` defaults to `object: threads`, listing recently updated
  conversations first. Optional `title` is one literal, case-insensitive title
  fragment. Optional `thread_id` selects one exact conversation.
- To browse `messages` or `tool_calls`, provide one `thread_id`. Records are
  chronological; there are no model-controlled sort keys or detailed filters.
- `limit` defaults to 50, with a maximum of 200. Continue with `next_cursor` and
  unchanged input. Message and tool-call fields provide a `read` object.
- Nested `filter`, message-body matching, argument/result matching, keywords,
  phrases, time/role/tool/status predicates, grouping and aggregation are not
  accepted by the tool schema or handler. Unsupported inputs fail explicitly.
- Reasoning, secrets and private provider state remain excluded. Tool arguments
  and confirmed results are available only through authorized content reads.

# Boundaries

## Retained tool sources

`content_read` takes exactly `source`, `start_byte` (inclusive), `end_byte`
(exclusive). Use the supplied `read` only if the preview is insufficient. A
page returns continuous `text` (at most 8,000 UTF-8 bytes) and `next_read`,
either the complete next request or null. No issued-handle table, cursor cache
or query snapshot is needed to resume. Each boundary must be a rune boundary.
Head/tail previews supply the retained gap; each search hit supplies a small
context range. End of range is independent of source completeness and execution.
`tool_output_search` accepts one reference and a case-sensitive literal of
1–256 UTF-8 bytes, default 20/max 32 matches, at most 1 MiB scanned per call.
Continue from its returned offset; it is not a global conversation index. Both
reconstruct readable scope, including canvas/automation restrictions, and
require exact reference thread membership on every call. References grant no
authority; source completeness, preview omission and execution stay separate.
All three tools dispatch through the same explicit thread-query membership check;
the `thread_` name prefix does not identify the complete tool family.

## Authorization owner

Authenticated session authority supplies read permission, user, endpoint and
namespace identity. Redeven reconstructs the readable scope for every page and
read. Tool parameters and returned references never grant authority. Changed
scope invalidates frozen cursors; a new query starts under current permission.
The adapter uses published Floret public APIs and never reads Floret SQL or
reconstructs canonical records.

## Historical results and presentation

Saved query/read results remain previewable after restart and after their
original refs expire. The historical aggregate result renderer remains solely
for immutable already-saved tool exchanges; it cannot dispatch aggregation.
Private query contents are not added to Activity snapshots. The intent label
and explicitly opened, bounded result preview remain the presentation boundary.

## Storage and execution

The canonical owner stores source locators and metadata. Flower requires no
full-text index and schedules no startup or background indexing. Metadata-only
browsing requests one thread's ordered records; canonical full content is read
only as needed. Floret's retired optional indexing declarations are not a
product capability. The engine's published query API may retain compatibility
filters without exposing those filters to Flower's model tools.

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
