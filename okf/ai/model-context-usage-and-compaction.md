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

Retry after failed Resume reuses the instruction once. Check failed turn/run IDs. Floret selects identical history for execution, compaction, restart and Fork. Keep restart environment updates with pending input.

### Evidence and projection
Freeze trigger candidates, pressure and validated replacement. Install complete actor context before publishing version. Changed context bypasses text cadence. Coalesce equal snapshots with bounded text. Never accumulate host usage, invent budgets or infer capacity from weights.

### Independent capacity evidence
Preparation retains actual/limit bytes. HTTP 413 supplies no inferred counts. Keep the last confirmed token ratio. Explain capacity in its own units across cause-only events, reload and Desktop RPC. Missing history stays unknown regardless of error text.

Reconstruct typed causes before Engine recovery. Localize the image-history divider and measurements. Floret schema 34 protects current input, orders bounded summary batches and validates coverage. Failure or cancellation neither installs partial results nor replays completed tools.

### Foreground summary
Main and side conversations show phase and one monotonic server-sampled clock across retries, reconnects and batches. From batch two show merging while preparing, sending, waiting or writing. Label retry, validation and installation separately. Announce phase changes only. Elapsed time shows batch numbers from the second batch, current attempt first-text latency, retry count and latest classified reason. Keep composer and Stop available. Accept a matching active timeline entry from older runtimes.

Floret measures the covered request and may shrink client output reserve to 8,192 or 4,096 tokens. Truncation resumes full-budget splitting at the same cursor. Keep the active reasoning selection and reserve room for text above any explicit thinking budget. Classified HTTP/2 interruption permits bounded frozen replay. Log only accounting, timing, classification and operation ID. Redi summarizes in foreground. Speculation requires concurrent gateway and stable run authority.

Preserve ordered local and hosted tools, instructions, reasoning and cache identity on the authorized route. Rebuild after permission changes. Desktop validates the frozen search declaration against the executing profile. With hosted search, Responses and Chat send `tool_choice: none` alongside the original tools. Use the selected protocol regardless of endpoint or catalog membership. Tool activity or provider rejection fails the summary and preserves history. Reserve `compaction_hosted_tools_conflict` for protocols unable to represent isolation. Floret reports this failure once under optional pressure on an unchanged tool surface and proceeds with the legal request. Manual and required compaction surface the failure.

Validate native ranges against prior input/output using consumed history and unsplit fragment sources. Keep each response's reasoning, text and calls together. Append only the final directive to the covered head (developer role for OpenAI Responses). Later batches carry checkpoint and next range. Allow one same-cursor correction per malformed split checkpoint. Install after full coverage. Exclude remote continuation and provider state publication. Use Floret ranges and cache reports directly. Distinguish reads from input measurement and absent counts from zero.

### Timeline
Threshold tooltip shows measurement kind (calibrated, whole-request or provider preflight), previous input and scope, and protocol prefix changes. Execution usage may span calls. Retain decision-time evidence.

Show one divider per installed checkpoint. Keep automatic no-ops, including historical hosted conflicts, out of live rows, reading pages, activity boundaries and notifications. Keep canonical records and paging intact. Only explicit manual no-ops receive feedback, once at the anchor or on a live unanchored completion. Localize lifecycle and missing data, wrapping original errors. Live and paged success show frozen trigger and validated replacement projections only together. Include retained history, summary and overhead. Never substitute message-text estimates. Token triggers show projected input, threshold and window. Omit unsupported tooltips. Follow surface/global theme, prefer above within bounds and delay exit for hover/selection. Dismiss on Escape, Tab, blur, outside action or process collapse. Support touch, keyboard and independent Retry.

## Request measurement

Credential owner counts an uncalibrated threshold-crossing ordinary request at most once. Official stateless OpenAI Responses uses frozen `responses/input_tokens` input. Unknown fields, continuation or unverified endpoints retain conservative pressure. Counts confer no usage. Desktop binds prepared handle/fingerprint. RPC claims only validated transferred input.

Successful native input counts including zero anchor matching frozen prefix estimates or comparable full-estimate deltas. Reject output-only, aggregate or failed samples. History, execution surface or compaction lineage changes invalidate reuse.

Official DeepSeek binds transparent stateless input to the actual attempt. Compatible HTTP Responses requires confirmed model, disabled truncation, consistent totals and full tool/item/field attribution without hidden continuation, opaque input or executed search. Count cached input once. Estimate output only for replay. Require next frozen prefix match.

For matching stateless Responses replay, budget reported output once at the committed native boundary. Encrypted bytes give no token count. Otherwise retain known history with approximate additions. Popup shows measured input only. Near capacity change ring tone/accessibility only. Never recalculate ring or historical compaction from projection.

Kimi Code `k3.1-pro` HTTP Responses proves submitted input only with completed matching model, disabled truncation and consistent native totals. Exclude hidden continuation, hosted execution and encrypted reasoning. No response-end proof. Other Kimi uses common input reference. Opt-in `TestKimiCodeLiveContextCalibration` measures synthetic usage and automatic compression.

Desktop handles last through logical settlement/discard. Closing one attempt preserves live replay. Floret v7.107.4 validates saved DeepSeek assistant boundaries inside grouped messages when Retry adds tools after reasoning. Forward opaque state unchanged. Restart/Fork preserve effects and history without replay.

Isolate consumers with one-part credit, bounded reassembly and per-request cancellation. Client ACK transfers handles. Earlier cancellation releases resources. Reject old peers at handshake. Floret owns 90% threshold and output reservation. Failed/canceled attempts prove no committed response.

## Manual compaction
Pure compact ends on install/noop. Prepare Goal continuation in the same Engine execution under current review. Upstream owns Stop, Retry and restart.

### Explicit manual intent
`POST /_redeven_proxy/api/ai/threads/{id}/context/compact` takes `storage_generation`, `client_request_id` and optional `continue_goal`. True requires an active canonical Goal for `goal_continuation`. Failure/noop stays actionable.

# Boundaries

Floret persists and revalidates measurements and owns convergence and commit. No retroactive `/compact` success. [Cache rates](model-request-reuse.md#cache-usage-presentation) require confirmed coverage. [Qualification](../operations/flower-compaction-qualification.md#contract) owns isolated checks.

# Evidence

[Resume recovery](../../internal/ai/flower_resume_retry_test.go) checks the provider input and Redi detail after Stop, a failed summary, restart and Retry.

internal/ai/floret_thread_context.go and internal/flower_ui/src/runtimeCurrentView.test.ts own projection; HTTP proof-isolation/WebSocket lifetime/hidden-execution/explicit-zero tests cover boundaries.
