---
type: AI Runtime Contract
title: Model provider surface and history
tags: [ai, models, providers, history]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns provider history/rendering lineage; host supplies models/prompts/policy/ephemeral overlays. Typed output reconciles terminal/done events and exact argument bytes. Activity is presentation,never replay state. History/account/model boundaries and frozen retries prevent silent reconstruction or effect replay.

# Contract

## Tool argument ownership

Floret validates and corrects schemas. Desktop Model Source RPC v9 retains malformed or non-object nonempty args_json. Reject older peers before streaming. Check hosted support, retain authorized definitions/native input and check hosted execution isolation for [compaction](model-context-usage-and-compaction.md#foreground-summary). Object adapters retain args. Reject dual authority. Missing ID/args or incomplete stream fails transport. Keep canonical rejection/paired feedback without host repair or Activity. Only valid calls reach authorization/questions/execution. Preserve effects for explicit Retry on exhaustion. Share [names](tool-permission-runtime.md) across wire/execution/history without aliases or prompt rewrites.

## Responses

Strict OpenAI optional→required nullable,document omission;restore only adapter-added null,retain canonical null/required/false/0/empty. Non-strict DeepSeek unchanged. Completed reasoning ciphertext wins;matching terminal fills missing/null/empty only. Search done wins when only valid action.sources differ,no list merge;answer annotations independent. Terminal-only fallback validated,ordered done retained if omitted. Duplicate/ID/content/args/status/input/unknown-field/missing/byte faults strict.

Opaque SDK bytes/typed errors;CompleteWithDiagnostics exposes only safe path/boundary/count/authority,no values/queries/URLs. Localized post-completed conflict detail copyable. Attempt epochs are requests,not retries;validation cannot advance history/effects. PrepareResponsesHistory owns OpenAI/compatible/Qwen/ChatGPT:hosted receipts/ciphertext/functions survive disabled tools/search. Confirmed incomplete retains continuation snapshot;failed/interrupted none,ChatGPT rejects incomplete. Filter never advances.

Measure full native input. Only explicit API-key OpenAI responses_continuation+engine permission allows ID/suffix;others full. Freeze choice/request on retry,rejected ID never drops evidence,explicit config can force full. ChatGPT keeps OAuth/namespace/WS/upstream state. Old ID-only opt-in missing bytes unrecoverable,new state full envelopes,removal needs future-major migration. Prefix change clears IDs/suffix;upstream isolates model/account/secrets. Retry/Fork preserves facts/tools,clears source. CommitAssistant binds full text once before ordered functions;old split prefixes readable,remap only native-proven whitespace/save next success. Changed role/content/tool/namespace/order fails,no reset/replay. Safe history_detail carries reason/0based positions/count/allowlisted fields through IPC;distinguish pre-network from post-commit,manual Retry without unrelated setup.

Append-only lineage binds provider/model/reasoning/prompt/tools/adapter/context/state compatibility. Display saved Activity/neutral,not arbitrary JSON.

## Measurement/recovery

Floret renders/signs/counts with vocabulary or explicit multilingual BPE proxy,no host calibration/preflight. Server may differ;[usage](model-context-usage-and-compaction.md) and [recovery](model-request-recovery.md) own accounting/retry.

## Anthropic

Upstream owns HTTP/SSE/cache/attachments/signed output,host typed mappings. Max4ephemeral cache markers,not opaque state;cache-off retains signed history,secret change clears reuse. Completion survives restart/continuation;Retry/Fork/compaction preserve facts/clear source,no invented thinking conversion. Frozen retry resolves no attachments/new attemptID. Separate uncached/read/write usage,measured only complete partitions/no transformed hosted-signed input,else estimate. Failed stream bills without history advance,structured errors/limits diagnostic.

## DeepSeek temporary images

Upstream upload/validation/expiring reuse/accounting/replay. Official explicit HTTPS root(/v1 allowed):1h/48MiB;custom inline32MiB. Runtime/Desktop independently bind provider owner,endpoint/credential change rotates. HMAC-SHA256/random local key,not reusable plain credential hash. Reauthorize preparation,no host fileID storage/migration. Exact expired/missing allows one upstream reprepare;quota/upload/media never summary loops.

## Google Gemini

Stream Floret native `<Google API root>/interactions` via `x-goog-api-key` with `store=false` and cache control off. Default to `/v1beta`. Normalize only official `/v1beta/openai`. Preserve custom roots. Replay signed thoughts and function call/result IDs from opaque state against canonical history. Keep tools local. Resolve authorized attachments during preparation without exposing host refs. Reject unsupported sampling, format, cache and hosted search. Discard legacy Gemini Chat signatures and replay canonical history via Interactions.

# Boundaries

Host never stores provider envelopes,reconstructs history or infers authority. Canonical owners retain capacity/compaction.

# Evidence

Gateway/Desktop result/name,flower correction,Responses restart and Anthropic tests cover exact malformed/large-int arguments,wire/usage/signed history,attachments/cancel/restart/Retry without replay. Hosted-search fixtures use no production state.
