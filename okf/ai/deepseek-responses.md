---
type: AI Provider Contract
title: DeepSeek Responses
tags: [ai, provider, deepseek]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Flower routes the DeepSeek provider to the published Floret Responses gateway. Floret owns `/responses` rendering, SSE parsing, reasoning, usage normalization,
function-call validation, and opaque provider history. Each request sends full input history.

# Contract

Omit `messages`, `enable_search`, `previous_response_id`, `store` and `include`. Floret checks public URLs, redirects, response limits, cancellation, sanitization and tool Activity.

## Flash and Pro

The [December 14 update](https://api-docs.deepseek.com/updates/) names `deepseek-flash` V4.1 Flash 1214. Keep `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` as distinct IDs for that text/image model. `deepseek-v4-pro` takes text. All support 1,048,576 context and 393,216 output tokens with Off, low, high (default) and max reasoning.

Follow Floret `DeepSeekModelCapabilities`. Flash uses Search API and Pro Responses `web_search`. Review newer web tools separately.

## Model-specific image input
Use native images when `input_modalities` permits. Otherwise supply manifests for model-directed handling. Pass opaque state through without mirroring it.

# Boundaries

Floret retains raw reasoning/search items across capability changes. Replay canonical conversation while excluding ephemeral supplemental host context from provider continuation.

# Evidence

- `redeven:internal/ai/model_gateway_deepseek.go` - Source.
