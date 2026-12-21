---
type: AI Runtime Contract
title: Context usage, measurement and compaction
tags: [ai, models, context, compaction]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Floret owns usage, pressure, recovery and atomic compaction. Redeven projects confirmed tokens, request bytes and image counts/decoded bytes independently with preparation or response stage. Hosts never reconstruct canonical history or install partial checkpoints.

# Contract

## Usage and recovery

Retry failed Resume by exact turn/run, reusing instruction once. Execution, compaction, restart and Fork share history. Keep restart environment updates with pending input.

### Evidence and projection
Freeze trigger candidates, pressure and validated replacement. Install full actor context before version. Publish changes immediately. Coalesce equal snapshots with bounded text. No host totals, invented budgets or weight-based capacity.

### Independent capacity evidence
Preserve actual/limit preparation bytes and last confirmed token ratio. HTTP 413 implies no counts. Keep original units through cause-only events, reload and Desktop RPC. Never infer history from errors. Restore typed causes before Engine recovery. Localize image-history divider and measurements. Schema 34 protects current input and orders bounded batches. Failure/cancellation never replays completed tools.

### Foreground summary
Main and side chats share phase and one monotonic server clock through retries, reconnects and batches. From batch two show number and merging while preparing, sending, waiting or writing. Distinguish retry, validation and install. Announce phase changes only. Show first-text latency per attempt, retry count and latest reason. Retain composer, Stop and matching legacy active entries.

Floret measures covered input and may reserve 8,192 or 4,096 output tokens. On truncation split at same cursor with full budget. Preserve reasoning and text space above explicit thinking budgets. Allow bounded frozen replay for classified HTTP/2 interruption. Log only accounting, timing, classification and operation ID. Summarize in foreground. Speculation needs concurrent gateway and stable authority.

Preserve authorized route, ordered local/hosted tools, instructions, reasoning and cache identity. Rebuild on permission changes. Desktop checks frozen search against executing profile. With hosted search send original tools and `tool_choice: none` on Responses/Chat regardless of endpoint/catalog. Tool activity or rejection fails summary without changing history. Only protocols lacking isolation yield `compaction_hosted_tools_conflict`. Under optional pressure report once per unchanged tool surface then proceed if legal. Otherwise surface failure.

Validate native ranges against prior input/output, consumed history and unsplit sources. Keep reasoning, text and calls together per response. Append only final directive to covered head (OpenAI Responses developer role). Later batches carry checkpoint and next range. Allow one same-cursor correction per malformed split checkpoint. Install on full coverage. No remote continuation/provider state publication. Use Floret ranges and cache reports. Distinguish reads from measurement, missing from zero.

### Timeline
Threshold tooltip shows decision-time measurement (calibrated, whole-request or provider preflight), prior input/scope and protocol prefix changes. Usage may span calls.

Show one divider per installed checkpoint. Hide automatic no-ops including historical hosted conflicts across live/paged UI, Activity and notifications. Preserve records/paging. Report manual no-op once at anchor or live unanchored completion. Localize lifecycle and missing data with original errors. Show only paired frozen trigger and validated replacement including retained history, summary and overhead. Never estimate from text. Token triggers show projected input, threshold and window. Omit unsupported tooltips. Match theme, prefer above within bounds, delay exit for hover/selection. Dismiss on Escape, Tab, blur, outside action or collapse. Support touch, keyboard and independent Retry.

## Request measurement

Credential owner counts uncalibrated ordinary threshold crossings once at most. Official stateless OpenAI Responses uses frozen `responses/input_tokens`. Unknown fields, continuation or unverified endpoints retain conservative pressure. Counts confer no usage. Desktop binds prepared handle/fingerprint. RPC claims only validated transferred input.

Anchor matching frozen prefixes or comparable estimate deltas on successful native input, including zero. Reject aggregate/output-only samples. Invalidate on history, surface or compaction lineage change.

Official DeepSeek binds transparent stateless input to actual attempt. Compatible HTTP Responses needs confirmed model, disabled truncation, consistent totals, full tool/item/field attribution and no hidden continuation, opaque input or executed search. Count cache once. Estimate output only for matching frozen replay. Kimi Code `k3.1-pro` with matching completed model, truncation off and consistent totals proves submitted input only. Exclude hidden continuation, hosted execution and encrypted reasoning. Other Kimi uses common input reference.

Budget reported output once at matching stateless Responses replay’s committed native boundary. Ciphertext implies no count. Otherwise approximate additions to known history. Popup shows measured input only. Near capacity change ring tone/accessibility only. Never derive ring or historical compaction from projections.

Desktop handles survive attempt closure through logical settlement/discard. ACK transfers handles. Earlier cancellation releases resources. Require compatible handshake, one-part credit, bounded reassembly and per-request cancellation. Floret owns 90% threshold and output reserve. Failed/canceled attempts prove no committed response.

Floret v7.107.4 validates saved DeepSeek assistant boundaries inside grouped messages when Retry adds tools after reasoning. Preserve opaque state. Restart/Fork retain effects and history without replay.

## Manual compaction
Pure compact ends on install/no-op. Prepare Goal continuation in same Engine execution under current review. Upstream owns Stop, Retry and restart.

### Explicit manual intent
`POST /_redeven_proxy/api/ai/threads/{id}/context/compact` takes `storage_generation`, `client_request_id` and optional `continue_goal`. True requires active Goal for `goal_continuation`. Keep failure/no-op actionable.

# Boundaries

Floret persists/revalidates measurements and owns convergence/commit. No retroactive `/compact` success. [Cache rates](model-request-reuse.md#cache-usage-presentation) need confirmed coverage. Isolate [qualification](../operations/flower-compaction-qualification.md#contract).

# Evidence

[Resume](../../internal/ai/flower_resume_retry_test.go) checks provider input and detail after Stop, failed summary, restart and Retry. Opt-in `TestKimiCodeLiveContextCalibration` checks synthetic usage and compaction. See `internal/ai/floret_thread_context.go` and `internal/flower_ui/src/runtimeCurrentView.test.ts` for projection.
