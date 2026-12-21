---
type: AI Runtime Contract
title: Model request reuse
tags: [ai, providers, cache, usage]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Floret alone governs reuse of canonical state. Redeven runs one prepared request with one Responses consumer. Neither adapters nor supplemental context can enable extra reuse. Desktop model-source RPC v9 carries policy introduced by RPC v4 and Runtime/Desktop epoch 68.

# Contract

Estimate/fingerprint full input. OpenAI Responses (including custom `openai` API-key endpoints) and official Chat send URL-safe keys ≤64 ASCII characters hashing Floret namespace, provider, normalized endpoint and account. Omit for disabled reuse or generic `openai_compatible`.

[Compaction](model-context-usage-and-compaction.md#timeline) retains key, ordered declarations and eligible native input. Compare execution control separately. First batch may reuse prefix. Checkpoints or new prefixes may reduce hits. Report native cached/total input per batch and overall without filling gaps.

## Composer predictions

[Predictions](../ui/flower-conversation-preferences.md) need separate gateway authorization. Reuse system prompt, reasoning, ordered declarations and namespace only if completed source, route and history match latest request. Isolate samples without declarations on model change, missing checkpoints or overlays. Limit drafts to transient post-answer instructions. Neither enters history.

Local Responses keeps definitions with `tool_choice: "none"`. Only OpenAI API-key samples may keep native search. Omit hosted tools on compatible routes and all definitions unless execution can be disabled. Reject tool output. Restore only locally validated items. No continuation IDs or ordinary state changes.

Log prefix choice, reads, outcome and duration without content. Divide reads by total input over measured samples. Distinguish missing counts from zero. Exclude from thread totals.

## Workspace review

[Auto approval](tool-permission-runtime.md) uses a separate active-provider attempt. For caching hash instructions, provider, model and environment principal. Providers decide hits. Put static policy before bounded canonical instructions, status and operation. Include full scope/permission arguments once. No continuation, tools or grant reuse.

`Service.FlowerLiveMetrics().WorkspaceReviews` tracks lifetime requests, duration and native usage outside thread totals, latest request and pressure. Divide reads by positive total disjoint uncached/read/write tokens. Count reasoning once. Interrupted reports may be absent.

## Responses continuation configuration
`config.AIProvider.EffectiveResponsesContinuation` alone sets policy. Keep complete canonical input without IDs.

## Cache usage presentation
Context tooltip shows latest completed and session hit rates from confirmed Floret usage. Clear recent data at model/compaction boundaries. Preserve history without backfill.

# Boundaries

One HTTP/WebSocket generation per attempt. Route unsupported upgrades, recoverable connection errors, interruptions, missing completion and precise pre-output stale continuation to Engine budget/backoff. No transport history or second retry loop.

In-memory SHA-256 fingerprints compare OpenAI settings, continuation and prefixes without authenticating. Credential rotation invalidates live connections before reuse.

# Evidence

- `redeven:internal/ai/model_gateway_openai_connections.go` - Transport.
- `redeven:internal/ai/model_gateway_openai_cache_integration_test.go` - Cache.
