---
type: AI Runtime Contract
title: Model provider surface and history
tags: [ai, models, providers, history]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns provider history and rendering lineage. Hosts supply models, prompts, policy and ephemeral overlays. Typed output reconciles terminal/done events and argument bytes. Preserve account/model boundaries and frozen retries. Activity never drives replay.

# Contract

## Tool argument ownership

Floret validates schemas and pairs correction feedback. Desktop Model Source RPC v9 retains nonempty `args_json` even malformed or non-object. Reject older peers before streaming. Check hosted support and [compaction](model-context-usage-and-compaction.md#foreground-summary) isolation. Preserve authorized tools/native input. Object adapters keep args. Reject dual authority. Missing ID/args or incomplete stream fails transport. Keep rejections outside Activity without repair. Only valid calls reach policy, questions or execution. Preserve effects for explicit Retry. Share exact [names](tool-permission-runtime.md) without aliases or prompt rewrites.

## Responses

Strict OpenAI converts optional fields to required nullable. Document omission. Restore only adapter-added null. Keep canonical null, required, false, zero and empty values. Non-strict DeepSeek stays unchanged. Completed reasoning ciphertext wins. Matching terminal fills gaps only. Prefer search done when only valid `action.sources` differ. Never merge lists. Annotations remain independent. Validate terminal fallbacks and retain omitted ordered done items. Reject all other mismatches, duplicates, missing or unknown fields and byte faults.

Keep SDK bytes opaque. `CompleteWithDiagnostics` exposes safe path, boundary, count and authority only. Localize copyable post-completion conflicts. Epochs identify requests. Validation never advances history/effects. `PrepareResponsesHistory` retains hosted receipts, ciphertext and functions across tool/search disablement for OpenAI, compatible, Qwen and ChatGPT. Only confirmed incomplete retains continuation snapshots. ChatGPT rejects incomplete. Filtering never advances.

Measure full native input. ID/suffix requires API-key OpenAI, explicit `responses_continuation` and Engine permission. Config may force full. Freeze request on retry. Retain rejected-ID evidence. Preserve ChatGPT OAuth/namespace/WS/upstream state. Legacy ID-only missing bytes are unrecoverable. Keep new envelopes complete until major migration. Prefix change clears IDs/suffix. Isolate model/account/secrets. Retry/Fork retain facts/tools but clear source.

`CommitAssistant` binds full text once before ordered functions. Read legacy split prefixes. Remap only native-proven whitespace on next success. Reject role/content/tool/namespace/order changes without reset/replay. IPC `history_detail` exposes reason, zero-based positions, count and allowlisted fields. Separate pre-network from post-commit failures. Allow manual Retry without unrelated setup. Append-only lineage binds provider/model/reasoning/prompt/tools/adapter/context/state. Show saved Activity or neutral fallback only.

## Measurement/recovery

Floret renders, signs and counts with vocabulary or multilingual BPE proxy. No host calibration/preflight. See [usage](model-context-usage-and-compaction.md) and [recovery](model-request-recovery.md).

## Anthropic

Upstream owns HTTP/SSE, cache, attachments and signed output. Host maps types. Use ≤4 ephemeral cache markers. Cache-off preserves signed history. Secret changes clear reuse. Completion survives restart/continuation. Retry/Fork/compaction retain facts without source or invented thinking. Frozen retry reuses attachments with a new attempt ID. Measure uncached/read/write only for complete partitions without transformed hosted-signed input. Otherwise estimate. Failed streams bill without history advance. Keep structured errors/limits diagnostic.

## DeepSeek temporary images

Upstream handles uploads, validation, reuse, accounting and replay. Official HTTPS root (optional `/v1`) allows 1h/48 MiB, custom inline 32 MiB. Runtime/Desktop independently bind owners via HMAC-SHA256 and random local keys. Rotate on endpoint/credential changes. Reauthorize preparation. Never store/migrate file IDs. Reprepare once on confirmed expiry/absence. No quota/upload/media summary loops.

## Google Gemini

Stream Floret `<Google API root>/interactions` via `x-goog-api-key`, `store=false`, cache off. Default `/v1beta`. Normalize only official `/v1beta/openai`. Replay signed thoughts and function call/result IDs against canonical history. Keep tools local. Prepare authorized attachments without host refs. Reject unsupported sampling, format, cache and hosted search. Discard legacy Chat signatures and replay via Interactions.

# Boundaries

Hosts never store envelopes, reconstruct history or infer authority. Canonical owners handle capacity/compaction.

# Evidence

Gateway/Desktop, correction, Responses restart and Anthropic tests cover malformed/large-int arguments, wire usage, history, attachments and Retry without replay. Isolate hosted-search fixtures.
