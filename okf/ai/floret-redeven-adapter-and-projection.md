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

On facts loss close workspace observers and rebind one facts subscription. New baselines do not wait for missed account/plugin/Computer/workload cleanup. Reconcile only affected owners; retry unresolved summaries with capped backoff. Never release unconfirmed leases or infer idle from missing summary. Rebind/close cancels worker. Use authorized summary pages. [Goals](flower-goals.md) use optional public controller; ordinary executable items require strict identity.

## Observation

Current readers use [published sibling pages](../ui/flower-thread-selection.md#continuous-history-and-concurrent-activity). Compatibility window consumers alone need bounded outlines at the accepted leaf without changing observer slots. Preserve inclusive ranges and exceptions in canonical order. Fold only settled processes in ended turns, not approvals, unresolved effects or trailing output. Interior compaction breaks sequence; expansion restores original divider. Count only same-path ranges, subtract mounted tools and load detail at gap. Never use outlines for lifecycle, editing or model history.

Use public ThreadFactsSource, ThreadWindowSource and body readers. v7.87.4 owns lazy bounded text, startup reuse and single-mutation titles (16 KiB prefix, no detail/index write). Blank-module adoption qualifies historical continuation/reopen. v7.106.2 retires old-interest resident/deferred details with ordered baselines. No compensating reads, diffs, subscriptions or storage. Expand historical zero-byte Activity defaults only via Floret.

Reauthorize endpoint/user/namespace. Locators grant nothing. Equal rail facts retain cache identity. Conversation and SubAgent have distinct cancellable observer slots; a [side reader](flower-thread-fork-coordination.md#parent-scoped-membership) owns its own observer. Off-window Computer uses server-only evidence. [Delivery](../ui/flower-live-timeline.md) · [Qualification](../operations/flower-live-queue-performance.md#contract)

## Model result and UI

v7.112.0 owns full/head-tail output. v7.113.0 retains typed `result`, separate `status` and `retained_output` with exact bytes through Retry/restart. Capture privacy-processed content before UI pruning. Generic valid JSON fits 8,000 UTF-8 bytes including escaping and omitted-middle marker; never slice encoded JSON. Keep typed outcomes and specialized file/Computer/media/child/plugin contracts.

[Final encoder](../../internal/ai/tool_result_encoding.go) applies execution facts/privacy/JSON, then Text plus `Decoder.UseNumber` snapshot. Project Activity independently; Floret's uncertainty warning is outside payload budget. Report encoding loss separately from owner error, invocation, completed_actions, needs_observation and target. Malformed metadata does not change confirmed prefix or uncertain remainder. Empty prefix does not prove no effects. Completion is not success. Model chooses authorized observation; encoding alone cannot confirm/retry. Unsafe encoding is infrastructure failure.

`runtime.CoreControlDefinitions()` owns `user_ask`; no alternate schema/model-only `open_subagent`. Preserve answer/cancel on restart. Render new answers as retained conversation text, no `is_secret` or content inference. Protect released private questions; mixed legacy receipts expose ordinary answers only. Acceptance consumes prompt despite rendering error. Recover by reading, never resubmitting. Pending input precedes active execution. Evidence IDs grant nothing. Computer help binds same-turn call/target. Write/select_or_write supports custom text; InputRequired is distinct. `request_key` dedupes browser sends, not invocations.

HTTP fixtures cover strict OpenAI/non-strict DeepSeek controls on six surfaces, guidance/continuation, compact/secret answers. Schema alone cannot verify wire. Takeover restart/return forbids replay.

# Boundaries

Redeven authorizes resources and maps DTOs. No Floret internal imports/store access/migration, retired run handler, lifecycle inference from prose/time or parallel event/retry/replay state.

# Evidence

- [HTTP publications and canonical reopen](../../internal/ai/flower_output_sources_integration_test.go); mapper and browser tests consume the sanitized checkpoints.
- `redeven:internal/ai/floret_runtime.go`
