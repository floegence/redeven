---
type: Provider Compatibility Review
title: Provider API and catalog review
tags: [ai, models, providers, compatibility]
lifecycle: active_evidence
reviewed_at: "2026-12-15"
---
# Summary

Runtime lists 99 reviewed presets across ten providers. The December 15 refresh uses the [source](../../scripts/model-catalog/upstream.json) pinned by [Floret v7.163.0](https://github.com/floegence/floret/tree/v7.163.0). Redeven also qualifies OpenAI Responses and Kimi Code subscriptions.

# Contract

[Catalog](../../internal/config/model_catalog.generated.json) pins IDs, limits, inputs and efforts. [Overrides](../../scripts/model-catalog/overrides.json) document sources, exclusions and search. [Directory](model-directory-and-selection.md) owns selection, scope and availability. [ChatGPT](chatgpt-account-lifecycle.md#local-admission) intersects account and reviewed capabilities. OpenRouter discovers tool models, Ollama installed models and serving limits.

## December 15 catalog review

Added six presets and retired nineteen including Claude Opus 4.5, Gemini 4 Argon, Groq Qwen 3.6, older Qwen and Moonshot K2. Preserve saved IDs and validate preferences against [legacy capabilities](../../internal/config/model_catalog_legacy.json). Unspecified Floret Moonshot defaults to Kimi K3.1 Pro.

- [DeepSeek V4.1 Flash 1214](deepseek-responses.md) updates its label, keeping Flash ID and both aliases.
- [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) supports Responses functions/search, 1,050,000 context, 128,000 output and low/medium/high/xhigh/max efforts. Persistent reasoning requires separate protocol. Astra/Sol 6.2 and [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) retain Responses tools.
- [Z.ai](https://docs.z.ai/guides/overview/migrate-to-glm-new) keeps `chatglm` ID. GLM-5.4 and GLM-5.3-FlashX-Legal require low/high/max reasoning (default max). GLM-4-32B-0414-128K lacks effort controls. GLM-5.2 Off uses `thinking.type=disabled`.
- [Qwen4 Max and 35B-A3B](https://www.alibabacloud.com/help/en/model-studio/deep-thinking) use compatible Chat with effort or budget exclusively. New GLM/Qwen omit search. Qualify Qwen Responses separately.

## Provider protocols

Anthropic Messages SDK origin excludes `/v1`. [Fable](https://platform.claude.com/docs/en/build-with-claude/effort) always uses adaptive effort. xAI and Groq use Chat. Grok 4.3/4.5 efforts top out at high.

[Gemini 4 Neon and Hydrogen](https://ai.google.dev/gemini-api/docs/thinking) use [native Interactions](model-provider-surface-and-history.md#google-gemini) for text/images with 1,048,576 context, 65,536 foreground output and low through xhigh effort (default high). Long decode and native grounding remain unqualified.

## Kimi subscriptions and API

[Moonshot API](https://platform.kimi.com/docs/models) K3/K3.1 requires thinking without fixed sampling. K3.1 Pro defaults to max. [Kimi Code](https://www.kimi.com/code/docs/kimi-code/models.html) subscriptions separately default K3.1 Pro and Highspeed to high. All six IDs selectable Dec 15. Kimi schedules `k3` and `k3-256k` retirement for December 18, 2026 at 20:00 UTC+8. `kimi-for-coding` maps to K2.8 Preview, `kimi-for-coding-highspeed` to K2.7 Code Highspeed.

Use [Responses](https://platform.kimi.com/docs/api/responses.md) client Redeven. Replay reasoning, messages and tool pairs with original IDs. K3.1 Pro and K3 default to 262,144 context. [Tiers](https://www.kimi.com/code/docs/kimi-code/membership.html) govern 1,048,576 or Highspeed access. Stop retry on [quota](https://www.kimi.com/code/docs/kimi-code/error-reference.html) or [policy](https://www.kimi.com/code/docs/kimi-code/community-guidelines.html) errors. Honor Retry-After for temporary overload. Start fresh conversations across families.

# Boundaries

Qualify upstream before `GOWORK=off` consumption. Redeven owns credentials, subscriptions, regional endpoints and selection. Require declared adapter capabilities for unknown IDs and live accounts for entitlements/quota.

# Evidence

[Generator](../../scripts/model-catalog/test_generate.py) checks refresh, search and subscription limits. [Gateway](../../internal/ai/model_gateway_reasoning_test.go) checks serialized efforts, [HTTP](../../internal/codeapp/appserver/server_model_catalog_test.go) authenticated defaults and [browser](../../internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx) new/existing conversations.
