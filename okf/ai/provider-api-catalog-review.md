---
type: Provider Compatibility Review
title: Provider API and catalog review
tags: [ai, models, providers, compatibility]
lifecycle: active_evidence
reviewed_at: "2026-11-25"
---
# Summary

Runtime/Web/Desktop/iOS share an authenticated reviewed catalog. The November 25 Google/OpenAI refresh uses the November 10 base for other providers. Refresh preserves selections and conversation identities; audio/video/embeddings and specialized products remain outside this catalog.

# Contract

| Reviewed provider/model | Route and constraints |
| --- | --- |
| GPT-6.2 Astra/Sol | Responses for function tools and native web search; 1050000 context/128000 output, low/medium/high/xhigh/max, no Off. Account inventories still govern subscription access. |
| Gemini 4 Neon/Hydrogen | Gemini OpenAI-compatible Chat, signed tool continuation, text/image input, 1048576 shared context/65536 foreground output. Low/medium/high/xhigh, default high, no Off. No long decode or native grounding. |
| OpenAI GPT-6 Astra,6.1 Sol/Terra,6 Sol/Luna | Responses; Astra/Sol6.1/Terra tools require it. Terra/Sol6/Luna allow none,Sol6.1/Astra do not. Context1050000/output128000. |
| Anthropic Fable5.2,Opus/Sonnet/Haiku5.5 | /v1/messages,2023-06-01,SDK origin without/v1. Fable5.2 uses always-on adaptive effort low/medium/high/xhigh/max, default high;1M/128K. |
| Gemini4 Carbon/Argon,3.8Flash | /v1beta/openai/chat/completions, low/medium/high, opaque thought signatures. Gemini4 shared context1048576/output32768 is the conservative foreground ceiling; long decode is unqualified. |
| DeepSeek Flash(V4.1),v4Pro | Published Responses (Flash since7.19);Flash/official aliases image-capable,Pro text-only;off/low/high/max,393216output. Provider ignores built-in search. |
| Qwen3.8Max/Flash/OmniFlash | compatible-mode Chat; qualified search uses Responses. Omni tools/text-image→text;3.7Max/Plus output131072. |
| Moonshot K3.1Pro/Highspeed,K3,K2.7Code,K2.6 | Chat;K3/K3.1 mandatory thinking low/high/max,no fixed sampling, max_completion_tokens<=1048576/default131072;search unintegrated. |
| Kimi Code K3.1Pro/Highspeed,K3/256K,K2.8Preview,K2.7CodeHighspeed | Personal key,native /coding/v1/responses on api.kimi.com/ai,six reviewed IDs,no aliases/thinking-off fallback. |
| Z.ai GLM5.3/Flash/FlashX,5.2 | /api/paas/v4/chat/completions;FlashX1M/128K,mandatory thinking low/high/max. GLM5.2 high/max also permits Off via thinking.type=disabled;persist chatglm,display Z.ai. |
| xAI Grok4.7 | Chat supported/legacy, supplier prefers Responses for new features;low/medium/high/xhigh,default high,no off. |
| Groq GPT-OSS120B/20B,Qwen3.8-27B | /openai/v1/chat/completions;preview explicit. |
| OpenRouter | /api/v1/models tool-capable discovery;explicit selection retained. |
| Ollama | tags/ps/show then Chat;discover serving context/tools. |
| Custom compatible | Explicit endpoint/limits/capabilities retained. |

## October catalog refresh
upstream.json retains baseline/provider hashes. [ChatGPT admission](chatgpt-account-lifecycle.md#local-admission) intersects account inventory with reviewed capabilities.

## November catalog refresh

The November 25 scoped refresh uses Floret v7.123.0 and the same raw models.dev
SHA-256 `0e9a324d88b32ad6e14075997b9f1a0f71e367be0bebfb25b8404701ca03bd1f`.
Four general-purpose models enter the settings inventory; 20 deprecated presets
leave it. Their IDs remain readable during migration, not selectable defaults.
See [Gemini thinking](https://ai.google.dev/gemini-api/docs/thinking) and the
[GPT-6.2 tool protocol](https://developers.openai.com/api/docs/guides/latest-model).

Floret v7.114.0 owns the upstream review and GLM toggle correction. Redeven pins
the published module with Go 1.27.4 and consumes the same raw source SHA-256:
`d821c11956a5e995ae246e98eb45c304dbd98e79bec9956a77b54dc258e744be`.
The 128-model host catalog additionally qualifies Terra through Responses.
Sonnet4.5 and retired Qwen entries leave selectable defaults; saved selections,
custom models and historical IDs are not substituted. DeepSeek and its official
aliases use context1048576/output393216; Groq Qwen3.8 uses context131072.
Grok4.3/4.5 do not advertise xhigh because the supplier treats it as high.
Kimi Code K3.1 Pro/Highspeed default to high per the current subscription guide;
the Moonshot API still defaults to max. Explicit user choices remain intact.

The existing explicit-preset migration inventory retains the exact 25 retired
rows previously shipped by Redeven. This lets pre-selection-format profiles
load and migrate once without rejecting known IDs or reclassifying retired
presets as enabled custom models. It is migration evidence, never availability.

[OpenAI Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra),
[Claude effort](https://platform.claude.com/docs/en/build-with-claude/effort),
[Gemini limits](https://ai.google.dev/gemini-api/docs/thinking), and
[GLM thinking](https://docs.z.ai/guides/capabilities/thinking-mode) define the
new controls. [Qwen4 Max Preview](https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview)
is a limited Token Plan subscription preview, excluded from ordinary DashScope
defaults. New Anthropic/Google search remains not_integrated; catalog additions
do not grant account availability, change endpoints or enable native search.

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
