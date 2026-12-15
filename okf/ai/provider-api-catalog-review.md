---
type: Provider Compatibility Review
title: Provider API and catalog review
tags: [ai, models, providers, compatibility]
lifecycle: active_evidence
reviewed_at: "2026-12-15"
---
# Summary

Flower exposes 99 reviewed presets across ten providers through the Runtime model directory. The December 15 refresh uses the same [pinned source](../../scripts/model-catalog/upstream.json) as [Floret v7.163.0](https://github.com/floegence/floret/tree/v7.163.0). Redeven also qualifies OpenAI Responses models and the Kimi Code subscription.

# Contract

The [shipped catalog](../../internal/config/model_catalog.generated.json) records exact IDs, limits, modalities and effort controls. [Overrides](../../scripts/model-catalog/overrides.json) record review sources, exclusions and search decisions. The [directory](model-directory-and-selection.md) owns selection, connection scope and availability. [ChatGPT admission](chatgpt-account-lifecycle.md#local-admission) intersects account inventory with reviewed capabilities. OpenRouter discovers tool-capable models and Ollama discovers installed models and serving capabilities.

## December 15 catalog review

Six presets joined the selectable catalog. Nineteen deprecated presets left it, covering Claude Opus 4.5, Gemini 4 Argon, Groq Qwen 3.6, older Qwen models and Moonshot K2. Retain exact saved identities and validate their preferences against [historical presets](../../internal/config/model_catalog_legacy.json). The Floret Moonshot default for unspecified models is now Kimi K3.1 Pro. Redeven preserves explicit selections.

- [DeepSeek V4.1 Flash 1214](deepseek-responses.md) uses the existing Flash ID and both official aliases. The display revision follows the provider release.
- [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) uses Responses for function tools and hosted search, with 1,050,000 context and 128,000 output tokens. Fixed effort choices are low, medium, high, xhigh and max. Persistent reasoning has a separate protocol. Astra/Sol 6.2 and [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) retain Responses tools.
- [Z.ai](https://docs.z.ai/guides/overview/migrate-to-glm-new) retains the stored provider ID `chatglm`. GLM-5.4 and GLM-5.3-FlashX-Legal require reasoning with low, high or max effort and default to max. GLM-4-32B-0414-128K exposes no effort control. GLM-5.2 supports Off via `thinking.type=disabled`.
- [Qwen4 Max and 35B-A3B](https://www.alibabacloud.com/help/en/model-studio/deep-thinking) use compatible Chat with mutually exclusive effort and token budget. Search requires separate qualification on Responses. Search is disabled for the new Qwen and GLM presets.

## Provider protocols

Anthropic uses Messages with the SDK origin excluding `/v1`. [Fable](https://platform.claude.com/docs/en/build-with-claude/effort) uses always-on adaptive effort. xAI and Groq use Chat. Grok 4.3/4.5 expose high as the highest distinct effort.

Google uses native Interactions with provider-side storage disabled. Only the exact official `/v1beta/openai` root normalizes to `/v1beta`. Preserve custom roots, original function-call IDs and signed thought history in opaque Floret state. Reject unsupported Chat controls before dispatch. [Gemini 4 Neon and Hydrogen](https://ai.google.dev/gemini-api/docs/thinking) accept text and images with 1,048,576 context, 65,536 foreground output and low through xhigh effort, default high. Long decode and native grounding are unqualified.

## Kimi subscriptions and API

[Moonshot API](https://platform.kimi.com/docs/models) K3/K3.1 requires thinking and omits fixed sampling. K3.1 Pro defaults to max effort. [Kimi Code](https://www.kimi.com/code/docs/kimi-code/models.html) uses a separate subscription and defaults K3.1 Pro and Highspeed to high. All six subscription IDs remain available for selection on December 15. Kimi schedules `k3` and `k3-256k` retirement for December 18, 2026 at 20:00 UTC+8. `kimi-for-coding` identifies K2.8 Preview and `kimi-for-coding-highspeed` identifies K2.7 Code Highspeed.

Kimi Code uses native [Responses](https://platform.kimi.com/docs/api/responses.md) with client Redeven. Replay canonical reasoning, messages and tool pairs with original IDs. K3.1 Pro and K3 default to 262,144 context. Eligible tiers can select 1,048,576 or Highspeed. Quota and policy errors stop retries. Transient overload honors Retry-After. Use a fresh conversation when switching model family. See [membership](https://www.kimi.com/code/docs/kimi-code/membership.html), [errors](https://www.kimi.com/code/docs/kimi-code/error-reference.html) and [policy](https://www.kimi.com/code/docs/kimi-code/community-guidelines.html).

# Boundaries

Qualify upstream before consuming the published module with `GOWORK=off`. Redeven owns credentials, subscriptions, regional endpoints and model selection. Explicit adapter capabilities govern unfamiliar IDs. Account entitlements and live quota require a provider account.

# Evidence

[Generator tests](../../scripts/model-catalog/test_generate.py) check source refresh, search review and subscription limits. [Gateway tests](../../internal/ai/model_gateway_reasoning_test.go) inspect serialized effort controls. [HTTP tests](../../internal/codeapp/appserver/server_model_catalog_test.go) inspect authenticated directory defaults. [Browser tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx) exercise model selection for new and existing conversations.
