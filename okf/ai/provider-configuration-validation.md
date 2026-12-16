---
type: AI Configuration Contract
title: Provider configuration validation
tags: [ai, providers, credentials, settings]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Redeven owns configuration, credentials and Flower readiness across every settings entrypoint and provider-bundle save. Floret's public runtime contract is unchanged. Invalid saves preserve configuration and credentials; authentication/network failures remain execution errors.

# Contract

## Readiness and saving
Readiness checks stored secrets and selected catalog membership.

| Field | Rule |
| --- | --- |
| API key | Required for local providers except Ollama/custom compatible. Desktop and Redeven AI sources retain separate session authority. |
| Base URL | Optional adapter default for OpenAI/Anthropic/Gemini; explicit HTTP(S) otherwise. |
| Display name | Optional; derive from provider type/identity. |
| Models | Explicit named list or selected_models, including empty selection. Legacy exclusion profiles require review. Preserve unavailable selections without inventing capacity. |
| Limits | Published defaults may supply omitted limits. Explicit compatible/OpenRouter/xAI/Groq/Ollama models and custom catalog entries require context. Unknown discoveries require context, output and tools capability; reviewed models retain optional output limits. |
| Brave key | New or stored key required when Brave search is enabled. |

Google Interactions follows [native endpoint rules](model-provider-surface-and-history.md#google-gemini).

## Kimi Code
`kimi_code` requires its subscription key, official China/global coding endpoint and six reviewed identities, limits and efforts. A 1M override grants no entitlement. Reject unknown IDs, thinking-off and response-ID continuation during preparation.

# Boundaries

[Model directory](model-directory-and-selection.md) owns discovery and membership. Check external edits, reject incomplete saves and keep secret patches separate.

# Evidence

- redeven:internal/config/ai.go

- redeven:internal/config/kimi_code_test.go

- redeven:internal/ai/provider_adapter.go - Shared credential resolution and read failures.
