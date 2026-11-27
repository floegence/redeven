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

After facts subscription loss, close the old workspace observers and rebind one published Floret facts subscription. Registration admits new workspace baselines independently of cleanup for missed account, plugin, Computer and workload events. A cancellable worker reconciles only affected resource owners, retries unresolved summary reads with capped backoff, and never releases an unconfirmed lease. Rebinding again or closing the service retires the worker. Page reads use Floret's authorized summary-page reader; an authorized missing summary is not proof of an idle execution.

[Goals](flower-goals.md) use the optional public controller; ordinary executable items retain strict identity.

## Observation

On a history edge, Flower may request a bounded outline at the exact accepted leaf, without changing either observer slot. Floret returns inclusive source ranges or individual exceptions in canonical order. Only settled process in an ended turn may use a collapsed range; approval, unresolved effects, trailing output and other exceptions keep their identity. An interior compaction prevents tool-sequence continuity: its ordinary window restores the divider at its original anchor on disclosure. The interface retains range counts only with their endpoints on the same path, subtracts mounted tools, and loads detail from the exposed gap. Outline data never replaces live lifecycle, edit eligibility or model history.

Floret provides ThreadFactsSource, ThreadWindowSource and canonical body readers. v7.87.4 owns bounded/lazy text, startup reuse and single-mutation titles from at most 16 KiB canonical prefix without detail/index writes. Blank-module adoption checks historical reopen/continuation. v7.106.2 retires old-interest resident/deferred detail while preserving ordered semantics and explicit baselines; no host compensating diffs/reads/subscription or persistence. Historical zero-byte Activity defaults come from Floret only on expansion.

Reauthorize endpoint/user/namespace; locators grant nothing. Equal sidebar facts retain cache identity. Two cancellable slots per observer: conversation and child. Off-window Computer assistance uses server-only evidence. [Live delivery](../ui/flower-live-timeline.md) and [qualification](../operations/flower-live-queue-performance.md#contract) own budgets and transport; no schema change.

## Model result and UI

Floret v7.113.0 retains structured `result` with independent `status` and `retained_output`, preserving original types/full bytes through Retry/restart. v7.112.0 owns full-output/head-tail sources. Capture privacy-processed content before UI pruning; generic valid JSON fits 8,000 UTF-8 bytes including escaping and omitted-middle marker. Keep typed status/outcome outside preview and specialized file, Computer/media, child/plugin contracts. Never slice encoded JSON or replay because of content loss.

[Final encoder](../../internal/ai/tool_result_encoding.go) applies execution facts/privacy/JSON, then Text plus `Decoder.UseNumber` snapshot. Activity projects separately. Floret uncertainty warning is outside payload budget. Encoding loss emits factual unavailable/error metadata separate from owner error, invocation, completed_actions, needs_observation and target. Preserve confirmed prefix/uncertain remainder; malformed metadata cannot reclassify. Empty prefix is not no effects; completion is not success. Model decides allowed observation; no retry/confirmation solely for encoding. Unsafe encoding failure is infrastructure failure. Canonical questions retain answer/cancel across restart.

Floret owns `user_ask` through `runtime.CoreControlDefinitions()`; no alternate schema or model-only `open_subagent`. New answers are sent to the selected model and retained like ordinary conversation text; no `is_secret` flag or content detection. Released private questions retain their original semantics. Mixed legacy receipts expose only declared ordinary answers. An accepted prompt is consumed even if its view cannot render; recovery reads current state, never replays a submission. An unresolved input takes display precedence over active execution. Evidence IDs grant no permission; Computer help binds the actual same-turn call and target. Write/select_or_write supports custom text; tool-originated InputRequired stays separate. `request_key` is browser-send idempotency, not invocation identity.

Final HTTP fixtures check OpenAI strict and DeepSeek non-strict controls across six surfaces, guidance/continuation and compact/secret answers. Local schemas alone prove no provider payload. Computer takeover restart/return tests forbid replay.

# Boundaries

The adapter may add product authorization, resource resolution, DTO mapping, and browser-safe presentation. It must not import Floret internals, read or migrate Floret storage, create a legacy run handler, infer lifecycle from error text or timestamps, or introduce a second event/retry/replay state machine.

The obsolete logged max_tool_calls declaration is removed because it never enforced a limit.

# Evidence

- [Output-source integration fixture](../../internal/ai/flower_output_sources_integration_test.go) checks every intermediate HTTP-provider publication and canonical reopen; shared mapper and isolated browser tests consume its sanitized checkpoints.
- `redeven:internal/ai/floret_runtime.go` - Source.
