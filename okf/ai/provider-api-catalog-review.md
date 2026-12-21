---
type: Provider Compatibility Review
title: Provider API and catalog review
tags: [ai, models, providers, compatibility]
lifecycle: active_evidence
reviewed_at: "2026-12-15"
---
# Summary

The December 15 catalog review covers 99 presets across ten providers from [source](../../scripts/model-catalog/upstream.json) pinned by [Floret v7.163.0](https://github.com/floegence/floret/tree/v7.163.0), plus OpenAI Responses and Kimi Code subscriptions.

# Contract

[Catalog](../../internal/config/model_catalog.generated.json) pins IDs, limits, inputs and efforts. [Overrides](../../scripts/model-catalog/overrides.json) record sources, exclusions and search. [Directory](model-directory-and-selection.md) owns selection, scope and availability. [ChatGPT](chatgpt-account-lifecycle.md#local-admission) intersects account and reviewed capabilities. OpenRouter discovers tool models, Ollama installed models and limits.

## December 15 catalog review

Of 19 retirements, examples include Claude Opus 4.5, Gemini 4 Argon, Groq Qwen 3.6 and Moonshot K2. Six additions preserve saved IDs and [legacy capabilities](../../internal/config/model_catalog_legacy.json) for preference checks. Floret Moonshot defaults to Kimi K3.1 Pro.

- [DeepSeek V4.1 Flash 1214](deepseek-responses.md) retains Flash ID and aliases.
- [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) supports Responses functions/search, 1,050,000 context, 128,000 output and low/medium/high/xhigh/max efforts. Persistent needs separate protocol. Astra/Sol 6.2 and [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) retain Responses tools.
- [Z.ai](https://docs.z.ai/guides/overview/migrate-to-glm-new) retains `chatglm`. GLM-5.4 and GLM-5.3-FlashX-Legal require low/high/max reasoning (default max). GLM-4-32B-0414-128K lacks controls. GLM-5.2 Off uses `thinking.type=disabled`.
- [Qwen4 Max and 35B-A3B](https://www.alibabacloud.com/help/en/model-studio/deep-thinking) use compatible Chat with effort or budget exclusively. New GLM/Qwen omit search. Qualify Qwen Responses separately.

## Provider protocols

Anthropic Messages origin excludes `/v1`. [Fable](https://platform.claude.com/docs/en/build-with-claude/effort) requires adaptive effort. xAI/Groq use Chat. Grok 4.3/4.5 cap effort at high.

[Gemini 4 Neon/Hydrogen](https://ai.google.dev/gemini-api/docs/thinking) use [Interactions](model-provider-surface-and-history.md#google-gemini) for text/images, 1,048,576 context, 65,536 foreground output and low–xhigh effort (default high). Long decode and grounding remain unqualified.

## Kimi subscriptions and API

[Moonshot](https://platform.kimi.com/docs/models) K3/K3.1 requires thinking without fixed sampling. K3.1 Pro defaults to max. [Kimi Code](https://www.kimi.com/code/docs/kimi-code/models.html) K3.1 Pro and Highspeed default to high. All six IDs were selectable Dec 15. Kimi scheduled `k3`/`k3-256k` retirement for Dec 18, 2026 at 20:00 UTC+8. `kimi-for-coding` maps to K2.8 Preview, `kimi-for-coding-highspeed` to K2.7 Code Highspeed.

Use [Responses](https://platform.kimi.com/docs/api/responses.md) client Redeven. Replay reasoning, messages and tool pairs by original IDs. K3.1 Pro/K3 default to 262,144 context. [Tiers](https://www.kimi.com/code/docs/kimi-code/membership.html) govern 1,048,576 or Highspeed access. Stop on [quota](https://www.kimi.com/code/docs/kimi-code/error-reference.html) or [policy](https://www.kimi.com/code/docs/kimi-code/community-guidelines.html) errors. Honor overload Retry-After. Start fresh across families.

# Boundaries

Qualify upstream before `GOWORK=off` use. Redeven owns credentials, subscriptions, regional endpoints and selection. Unknown IDs need declared capabilities. Verify entitlements/quota live.

# Evidence

Checks cover [generation and limits](../../scripts/model-catalog/test_generate.py), [wire efforts](../../internal/ai/model_gateway_reasoning_test.go), [authenticated defaults](../../internal/codeapp/appserver/server_model_catalog_test.go) and [new/existing chats](../../internal/envapp/ui_src/src/ui/FlowerSurface.modelMenu.browser.test.tsx).
