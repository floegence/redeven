---
type: AI Runtime Contract
title: Model request reuse
tags: [ai, providers, cache, usage]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Floret controls reuse of canonical state. Redeven runs one prepared request with one Responses consumer. Neither adapters nor supplemental context can enable extra reuse. Desktop model-source RPC v9 carries the effective policy introduced with RPC v4 and Runtime/Desktop epoch 68.

# Contract

Estimate and fingerprint full input. OpenAI Responses (including custom `openai` API-key endpoints) and official OpenAI Chat Completions send deterministic URL-safe prompt keys up to 64 ASCII characters. Hash Floret namespace, provider, normalized endpoint and account identity. Omit keys for disabled reuse or generic `openai_compatible`.

[Compaction](model-context-usage-and-compaction.md#timeline) keeps the ordinary prompt key, ordered declarations and eligible native input. Compare the execution control separately. The first batch may reuse the covered prefix. A later checkpoint or a new post-installation prefix can reduce reuse. Report native cached input divided by total input per batch and across all batches, retaining missing counts as unknown.

## Composer predictions

[Predictions](../ui/flower-conversation-preferences.md) require separate gateway authorization. Floret reuses system prompt, reasoning, ordered declarations and prompt namespace only if completed source, route and canonical history match the latest request. Model changes, missing checkpoints or ephemeral overlays isolate sampling without declarations. Only the transient instruction after the answer may include a draft. Drafts and predictions stay outside history.

Local Responses retains definitions with `tool_choice: "none"`. Only OpenAI API-key samples can retain enabled native search. Generic compatible routes omit hosted tools. Omit definitions where execution cannot be disabled. Floret rejects tool output. Restore native items only from locally validated Responses history. Never send remote continuation IDs or alter ordinary request state.

Log prefix selection, cache reads, outcome and elapsed time without suggestions or request content. Divide reported reads by total input across measured samples. Missing counts differ from zero. Exclude samples from thread totals.

## Workspace review

[Auto approval](tool-permission-runtime.md) uses a separate active-provider attempt. Unless cache is off, hash instructions, provider, model and environment principal for routing. Providers decide prefix hits. Place static policy before bounded canonical user instructions, tool status and operation facts. Supply full scope and permission arguments once. Disable continuation, tools and grant reuse.

`Service.FlowerLiveMetrics().WorkspaceReviews` tracks lifetime requests, time and native usage reports separately from thread totals, latest request and pressure. Divide cache reads by positive total uncached, read and write tokens (disjoint). Count output reasoning once. Interruptions can lack reports.

## Responses continuation configuration
Only `config.AIProvider.EffectiveResponsesContinuation` decides provider policy. Keep complete canonical input even without an ID.

## Cache usage presentation
Show latest completed and cumulative session hit rates in the context tooltip. Project confirmed Floret usage, clear recent data at model/compaction boundaries and preserve historical totals without backfill.

# Boundaries

HTTP/WebSocket share one Responses consumer and one generation per attempt. Unsupported upgrades, recoverable connection errors, interruptions, missing completion and precise pre-output stale continuation return to Engine budget/backoff. Keep no transport history or second retry loop.

SHA-256 fingerprints compare OpenAI settings, continuation and prefixes in memory only. They confer no password or authentication authority. Credential rotation invalidates live connections before reuse.

# Evidence

- `redeven:internal/ai/model_gateway_openai_connections.go` - Source.
- `redeven:internal/ai/model_gateway_openai_cache_integration_test.go` - Floret thread acceptance.
