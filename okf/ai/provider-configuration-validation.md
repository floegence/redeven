---
type: AI Configuration Contract
title: Provider configuration validation
tags: [ai, providers, credentials, settings]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Redeven validates configuration, credentials and Redi readiness across settings and bundle saves. Invalid saves preserve existing configuration and credentials. Authentication/network failures are execution errors. Floret’s public contract is unchanged.

# Contract

## Readiness and saving
Check stored secrets and selected catalog membership.

| Field | Rule |
| --- | --- |
| API key | Required locally except Ollama/custom compatible. Desktop and Redeven AI retain session authority. |
| Base URL | Adapter default for OpenAI/Anthropic/Gemini or explicit HTTP(S) for all. |
| Display name | Defaults to provider type/identity. |
| Models | Named list or `selected_models`, possibly empty. Review legacy exclusions. Preserve unavailable choices without inventing capacity. |
| Limits | Allow published defaults. Explicit compatible/OpenRouter/xAI/Groq/Ollama and custom entries require context. Unknown discoveries need context, output and tools capability. Reviewed output limits stay optional. |
| Brave key | New or stored key when enabled. |

Google Interactions follows [native endpoint rules](model-provider-surface-and-history.md#google-gemini).

## Kimi Code
`kimi_code` requires subscription key, official China/global coding endpoint and six reviewed IDs, limits and efforts. A 1M override grants nothing. Reject unknown IDs, thinking-off and response-ID continuation at preparation.

# Boundaries

[Directory](model-directory-and-selection.md) owns discovery and membership. Check external edits, reject incomplete saves and separate secret patches.

# Evidence

- redeven:internal/config/ai.go

- redeven:internal/config/kimi_code_test.go

- redeven:internal/ai/provider_adapter.go - Shared credential resolution and read failures.
