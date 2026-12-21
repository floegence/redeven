---
type: AI Provider Contract
title: DeepSeek Responses
tags: [ai, provider, deepseek]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redi sends full history via published Floret `/responses`. Floret owns rendering, SSE, reasoning, usage normalization, function validation and opaque history. Floret checks public URLs, redirects, response limits, cancellation, sanitization and tool Activity.

# Contract

Omit `messages`, `enable_search`, `previous_response_id`, `store` and `include`.

## Flash and Pro

The [Dec 14 update](https://api-docs.deepseek.com/updates/) identifies `deepseek-flash` as V4.1 Flash 1214. Keep `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` distinct for this text/image model. `deepseek-v4-pro` takes text. All support 1,048,576 context and 393,216 output tokens with Off, low, high (default) and max reasoning.

Follow Floret `DeepSeekModelCapabilities`. Flash uses Search API, Pro Responses `web_search`. Review newer tools separately.

## Model-specific image input
Send native images per `input_modalities`, otherwise manifests for model-directed handling. Pass opaque state unchanged.

# Boundaries

Floret retains raw reasoning/search across capability changes. Replay canonical history without ephemeral supplemental host context.

# Evidence

- `redeven:internal/ai/model_gateway_deepseek.go` - Source.
