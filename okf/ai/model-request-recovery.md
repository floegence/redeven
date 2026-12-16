---
type: AI Runtime Contract
title: Model request recovery
tags: [ai, providers, recovery, diagnostics]
lifecycle: contract
reviewed_at: "2026-11-03"
---
# Summary

Floret owns deadlines, attempt identity, bounded replay, cancellation and draft retirement. Since v7.58.0 direct and Desktop paths share `provider.RetryAdviceForError`. Adapters supply HTTP, stream and close codes. Classifications never affect validation, recovery or tool dispatch.

# Contract

Use typed codes and reviewed messages for output gaps/conflicts, tool namespace or argument conflicts, invalid usage and native history preparation/commit failures. Keep causes and original messages separate. Never repair prior cancellations.

Floret v7.101.0 `FailureDetails` preserves authorized originals including status, native IDs and exact HTTP/SSE bytes (base64 JSON plus `original_body_text` for UTF-8). Mark partial reads incomplete. Exclude request headers, keys and prompts.

Normalize Responses failures before adding transport facts. Preserve versioned status, request/response IDs, terminal event, known output index and attempt through Desktop RPC, canonical storage and restart without replay. Read older envelopes without inferring missing facts. Log only numeric timings and safe classification. Flower shows the safe reason with collapsed original evidence, expandable and copyable verbatim as literal private text.

Show validated Floret `ToolRepetition` name, call ID, consecutive count, limit, prior feedback and non-execution with canonical thread, turn and run in the same detail. Exclude argument values. Never infer counts or feedback delivery for historical failures. Localize saved-result and explicit Retry guidance.

# Boundaries

[Provider history](model-provider-surface-and-history.md) remains canonical. Recovery never creates a product retry loop, durable transport ledger or automatic replay of uncertain tool effects.

# Evidence

- `redeven:internal/ai/floret_request_timeout_integration_test.go` - Tests.
- `redeven:internal/ai/provider_failure.go` - Source.
