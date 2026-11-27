---
type: AI Runtime Contract
title: Floret Redeven adapter and projection
tags: [ai, floret, adapter, projection]
quality_exception: Cross-boundary adapter contract spanning authorization, live projections, Activity sanitization, recovery, and browser ordering.
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Redeven authorizes ownership/resources and maps typed Floret views, updates, failures and safe Activity. Root/child/command receipts share bounded windows containing canonical Summary in the same baseline. No separately sampled preparation/watermark. Authorized history POST installs interest on the ordered observer; item POST expands only published frozen-live/manifest/hash-verified locators.

# Contract

On facts loss, close workspace observers and rebind one Floret facts subscription. Admit new baselines independently of missed account, plugin, Computer and workload cleanup. Reconcile affected owners only; retry unresolved summaries with capped backoff, never release unconfirmed leases. Rebind/close cancels the worker. Use authorized summary pages; missing summaries do not prove idle.

[Goals](flower-goals.md) use the optional public controller; ordinary executable items retain strict identity.

## Observation

At a history edge, request a bounded outline at the accepted leaf without changing observer slots. Floret returns inclusive ranges and exceptions in canonical order. Collapse only settled process in ended turns; preserve approval, unresolved effects and trailing output individually. Interior compaction breaks tool continuity; disclosure restores its original divider from the ordinary window. Count ranges only with same-path endpoints, subtract mounted tools and load detail at the gap. Outlines never replace lifecycle, edit eligibility or model history.

Use Floret ThreadFactsSource, ThreadWindowSource and canonical body readers. v7.87.4 owns lazy bounded text, startup reuse and single-mutation titles (16 KiB prefix; no detail/index writes). Verify historical reopen/continuation on blank-module adoption. v7.106.2 retires old-interest resident/deferred detail with ordered baselines; no compensating host reads, diffs, subscriptions or persistence. Expand zero-byte historical Activity defaults only via Floret.

Reauthorize endpoint/user/namespace; locators grant nothing. Equal sidebar facts retain cache identity. Two cancellable slots per observer: conversation and child. Off-window Computer assistance uses server-only evidence. [Live delivery](../ui/flower-live-timeline.md) and [qualification](../operations/flower-live-queue-performance.md#contract) own budgets and transport; no schema change.

## Model result and UI

Floret v7.113.0 retains structured `result` with independent `status` and `retained_output`, preserving original types/full bytes through Retry/restart. v7.112.0 owns full-output/head-tail sources. Capture privacy-processed content before UI pruning; generic valid JSON fits 8,000 UTF-8 bytes including escaping and omitted-middle marker. Keep typed status/outcome outside preview and specialized file, Computer/media, child/plugin contracts. Never slice encoded JSON or replay because of content loss.

[Final encoder](../../internal/ai/tool_result_encoding.go) applies execution facts/privacy/JSON, then Text plus `Decoder.UseNumber` snapshot. Activity projects separately. Floret uncertainty warning is outside payload budget. Encoding loss emits factual unavailable/error metadata separate from owner error, invocation, completed_actions, needs_observation and target. Preserve confirmed prefix/uncertain remainder; malformed metadata cannot reclassify. Empty prefix is not no effects; completion is not success. Model decides allowed observation; no retry/confirmation solely for encoding. Unsafe encoding failure is infrastructure failure. Canonical questions retain answer/cancel across restart.

Floret defines `user_ask` in `runtime.CoreControlDefinitions()`; no alternate schema or model-only `open_subagent`. The selected model receives new answers as retained conversation text, without `is_secret` or content detection. Preserve released private questions; expose only ordinary answers from mixed legacy receipts. Acceptance consumes a prompt even if rendering fails. Recover by reading state, never resubmitting. Pending input precedes active execution. Evidence IDs grant nothing; Computer help binds the same-turn call and target. Write/select_or_write permits custom text; tool InputRequired stays separate. `request_key` deduplicates browser sends, not invocations.

HTTP fixtures check OpenAI strict/DeepSeek non-strict controls on six surfaces, guidance/continuation and compact/secret answers. Schemas alone cannot verify wire payloads. Computer takeover restart/return forbids replay.

# Boundaries

Redeven authorizes resources and maps DTOs for safe browser presentation. Never import Floret internals, read/migrate its store, revive a legacy run handler, infer lifecycle from error text/timestamps or add an event/retry/replay state machine.

# Evidence

- [HTTP publications and canonical reopen](../../internal/ai/flower_output_sources_integration_test.go); mapper and browser tests consume the sanitized checkpoints.
- `redeven:internal/ai/floret_runtime.go`
