---
type: AI Runtime Contract
title: Model request reuse
tags: [ai, providers, cache, usage]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns reuse decisions/canonical state; Redeven runs one prepared request/Responses consumer. Failure follows ordinary turn recovery; supplemental context never enables reuse. Runtime/Desktop epoch 68 and model-source RPC v4 preserve Floret's effective request reuse policy.

# Contract

Adapters cannot broaden it.

Full input always owns estimates and fingerprints.

Official OpenAI Responses and Chat Completions requests use a deterministic,
URL-safe prompt cache key bounded to 64 ASCII characters. Redeven derives it
from Floret's namespace and the provider, normalized endpoint and account
identity without sending those values in plaintext. Disabled reuse and
non-official endpoints do not receive this key. A key-format change creates a
new provider cache namespace; it does not change canonical conversation state.

## Workspace review

Each [Auto approval review](tool-permission-runtime.md) uses the active provider with a separate request, scope and attempt. The cache routing hint hashes the review instructions, provider, model and environment principal. An explicit cache-off control suppresses the hint. Providers such as DeepSeek decide prefix hits from the rendered input. The static policy precedes current user instructions and operation evidence. Each request supplies its own complete scope, with permission arguments represented once. Review receives bounded canonical user instructions and tool status facts. Provider continuation, tool execution and reuse of earlier grants are disabled.

`Service.FlowerLiveMetrics().WorkspaceReviews` counts requests, elapsed time and native usage reports separately over the service lifetime. Uncached input, cache reads and cache writes are disjoint. Output includes reasoning exactly once. Divide cache reads by the sum of the three input counters for a token-weighted rate when the denominator is positive. Interrupted requests can lack a report. These auxiliary counters do not enter Floret's thread totals, latest request or context pressure.

## Responses continuation configuration
`config.AIProvider.EffectiveResponsesContinuation` is the sole provider-level decision. Complete canonical input remains available when the ID is omitted.

No gateway-specific retry or alternative history owner is introduced.

## Cache usage presentation
The existing context tooltip shows the latest completed request and cumulative session cache hit rates. Recent counters project Floret's canonical confirmed usage directly and clear with its existing model/compaction boundaries. Historical cumulative usage is neither rewritten nor backfilled.

# Boundaries

HTTP and WebSocket use one Responses event consumer and send at most one generation per attempt. Unsupported upgrade, recoverable connection failure, interrupted streams, missing completion and precise pre-output stale continuation return to the Engine's existing budget and backoff.

There is no persistent transport history or second retry owner.

OpenAI request settings, continuation state, and input prefixes use SHA-256 only
as equality fingerprints for in-memory reuse decisions. These digests do not
store or verify user passwords and grant no authentication authority. Credential
rotation separately invalidates the live connection before another request.

# Evidence

- `redeven:internal/ai/model_gateway_openai_connections.go` - Source.
- `redeven:internal/ai/model_gateway_openai_cache_integration_test.go` - Floret thread acceptance.
