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

The route never sends `messages`, `enable_search`, `previous_response_id`, `store`, or `include`.

Floret owns public-URL checks, cancellation, redirect restrictions, response limits, sanitization and tool Activity.

## Flash and Pro

The [December 14 update](https://api-docs.deepseek.com/updates/) identifies `deepseek-flash` as V4.1 Flash 1214. Preserve `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` as distinct callable IDs for the same model. All three accept text and images. `deepseek-v4-pro` accepts text. Each has a 1,048,576-token context and 393,216-token output ceiling. Reasoning defaults to high with Off, low, high and max available.

Floret's `DeepSeekModelCapabilities` owns search support. Flash uses the independent Search API and Pro uses Responses `web_search`. The provider's newer native web tools require their own protocol review.

## Model-specific image input
DeepSeek Vision is enabled by the selected model's `input_modalities`, just like vision models on other providers. Text-only models receive image attachment manifests for model-directed processing; native image content is rendered only when supported.

Redeven passes opaque state through without interpreting it or maintaining an image/history mirror.

# Boundaries

Floret owns raw response items, including reasoning and historical opaque search results. Supplemental-context Turns retain Floret's no-state privacy boundary: canonical conversation still replays, but ephemeral host context never becomes provider continuation state. Reading that history is separate from declaring new search tools; canonical records are not rewritten when the current capability is corrected.

# Evidence

- `redeven:internal/ai/model_gateway_deepseek.go` - Source.
