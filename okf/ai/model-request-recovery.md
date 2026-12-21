---
type: AI Runtime Contract
title: Model request recovery
tags: [ai, providers, recovery, diagnostics]
lifecycle: contract
reviewed_at: "2026-11-03"
---
# Summary

Floret owns deadlines, attempts, bounded replay, cancellation and draft retirement. Direct and Desktop paths share `provider.RetryAdviceForError` since v7.58.0. Adapter HTTP, stream and close classifications never alter validation, recovery or dispatch.

# Contract

Use typed codes and reviewed messages for output gaps/conflicts, tool namespace/argument conflicts, invalid usage and native history preparation/commit failures. Separate causes and originals. Never repair cancellations.

Floret v7.101.0 `FailureDetails` preserves authorized status, native IDs and exact HTTP/SSE bytes (base64 JSON plus UTF-8 `original_body_text`). Flag partial reads. Exclude request headers, keys and prompts.

Normalize Responses failures before transport facts. Preserve versioned status, request/response IDs, terminal event, known output index and attempt through Desktop RPC, storage and restart without replay or backfill. Log numeric timings and safe classification only. Show safe reason and collapsed original as expandable, copyable literal private text.

Pair validated `ToolRepetition` name, call ID, consecutive count, limit, prior feedback and non-execution with canonical thread/turn/run. Omit arguments. Never infer historical counts or feedback delivery. Localize saved-result and Retry guidance.

# Boundaries

[Provider history](model-provider-surface-and-history.md) stays canonical. No product retry loop, durable transport ledger or uncertain effect replay.

# Evidence

- `redeven:internal/ai/floret_request_timeout_integration_test.go` - Deadline.
- `redeven:internal/ai/provider_failure.go` - Failures.
