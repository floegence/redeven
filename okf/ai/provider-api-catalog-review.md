---
type: Provider Compatibility Review
title: Provider API and catalog review
tags: [ai, models, providers, compatibility]
lifecycle: active_evidence
reviewed_at: "2026-12-09"
---
# Summary

Runtime/Web/Desktop/iOS share an authenticated reviewed catalog. The November 25 Google/OpenAI refresh uses the November 10 base for other providers. Refresh preserves selections and conversation identities; audio/video/embeddings and specialized products remain outside this catalog.

# Contract

The [shipped catalog](../../internal/config/model_catalog.generated.json) records exact IDs, context/output limits, modalities and effort controls. [Review overrides](../../scripts/model-catalog/overrides.json) distinguish provider-specific review dates and exclusions. Selection is explicit: an advertised model or capability is not account entitlement.

Choose the reviewed transport for the intended capability. OpenAI function tools on Astra/Sol 6.1/Terra require Responses. Anthropic uses native Messages with SDK origin excluding `/v1`; Gemini uses native Interactions, retaining signed thought/function history in opaque state and original tool-call IDs. DeepSeek Flash/official aliases accept images, Pro is text-only; Responses does not enable built-in search. Qwen uses compatible Chat, Responses for qualified search. Moonshot K3/K3.1 uses mandatory thinking, no fixed sampling; Kimi Code is a distinct subscription transport. Z.ai keeps persisted `chatglm` identity. xAI/Groq use supported Chat; explicit previews stay previews. OpenRouter discovers tool-capable entries; Ollama discovers serving context/tools. Preserve custom endpoint declarations.

## October catalog refresh
upstream.json retains baseline/provider hashes. [ChatGPT admission](chatgpt-account-lifecycle.md#local-admission) intersects account inventory with reviewed capabilities.

## November catalog refresh

November 25 (Floret 7.123.0) refreshed only Google/OpenAI. [Pinned sources](../../scripts/model-catalog/upstream.json) retain both the raw source digest and November 10 base. GPT-6.2 Astra/Sol use Responses tools/search, 1,050,000 context, 128,000 output and low through max, no Off. Gemini 4 Neon/Hydrogen accept text/images, share 1,048,576 context with 65,536 foreground output and low through xhigh, default high, no Off. Long decode and native grounding are unqualified. See [Gemini thinking](https://ai.google.dev/gemini-api/docs/thinking) and [GPT-6.2 protocol](https://developers.openai.com/api/docs/guides/latest-model).

Four general-purpose entries joined and 20 deprecated presets left selectable inventory. This does not replace saved IDs or promote retired presets to enabled custom models; retain the separate exact 25-row legacy migration inventory. The earlier review qualified [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) tools via Responses, [Fable](https://platform.claude.com/docs/en/build-with-claude/effort) always-on adaptive effort and [GLM 5.2](https://docs.z.ai/guides/capabilities/thinking-mode) Off via `thinking.type=disabled`. Grok 4.3/4.5 do not advertise xhigh when mapped to high. Kimi Code K3.1 Pro/Highspeed default high, Moonshot API max. [Qwen4 Max Preview](https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview) is Token Plan only. No refresh enables unintegrated provider search or changes credentials/endpoints.

## December Google protocol update

December 9 retains the reviewed model inventory while switching Google's provider route to the native Interactions API. Only the exact official `/v1beta/openai` root normalizes to `/v1beta`; custom roots are preserved. Local tools use native function calls/results, signed thought history is replayed from opaque Floret state, and provider-side interaction storage remains disabled. Unsupported Chat-only controls are rejected before dispatch.

## Kimi review on October 24
October23 K3.1 release is qualified by Floret7.83.0 catalog/output/reasoning/tool replay and downstream public-gateway adoption. Six subscription IDs:K3/K3.1 Plus/Moderato default262144;Pro/Allegretto may select1048576/Highspeed. Offline refresh proves no credentials/entitlement/quota.

Native Responses replays canonical reasoning/messages/tool pairs, no response-ID continuation/invented IDs. Client=Redeven. Quota/policy429 stops retry; transient overload honors Retry-After. Kimi owns personal interactive membership/key/billing; new model family starts new conversation. Native search unintegrated. Live qualification needs eligible user key; fixtures cover routing/tools/reasoning/images/usage/cancel/errors.

Sources: [models](https://www.kimi.com/code/docs/kimi-code/models.html), [membership](https://www.kimi.com/code/docs/kimi-code/membership.html), [errors](https://www.kimi.com/code/docs/kimi-code/error-reference.html), [policy](https://www.kimi.com/code/docs/kimi-code/community-guidelines.html), [platform](https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart), [Responses](https://platform.kimi.com/docs/api/responses.md).

# Boundaries

Qualify upstream before published GOWORK=off consumption, no sibling/copies. Host owns credentials/subscriptions/selection/regional endpoints; supplier search alone cannot enable it. Runtime owns routing/projection; native Anthropic/Google preserve authentication/pagination, compatible providers use supported inventories. Unknown identity requires explicit adapter capabilities. [Directory](model-directory-and-selection.md) owns deadlines/scope isolation.

# Evidence

scripts/model-catalog/upstream.json retains pinned projection/SHA256. Model
gateway tests verify Terra tools, Fable/Gemini effort and GLM Off at the final
wire boundary; server_model_catalog_test.go verifies current model facts in the
authenticated HTTP response. Selection/restart and model settings/menu tests
protect user preferences. Kimi Code tests retain wire/replay/quota coverage.
