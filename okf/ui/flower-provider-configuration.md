---
type: UI Contract
title: Flower provider setup and account selection
tags: [ai, flower, settings, authentication]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Provider dialogs keep explicit access methods, keys, accounts and model selection independent. Use short names and access labels. Explain keys, quotas and saved methods in the access tooltip; model limits in the model tooltip. Icon links open official guidance.

# Contract

## Provider configuration
### Connection setup
OpenAI accepts API keys or verified local ChatGPT accounts. Keep flat endpoints and existing permissions.

Warn inline at 0 < context < 50,000 tokens. Hover, focus or tap reveals advice without reflow or blocking save.

Group identity, context/output and capabilities responsively. Usable input follows context × effective percentage (default 95%), independently of max output. Persist draft on provider save.

### Kimi
Offer API and Kimi Code separately under Kimi. Isolate key/endpoint/model drafts, clear on close and fence stale discovery on switch. Label fixed saved methods. Changing service adds a connection, preserving IDs, aliases, selection and history.

Code keeps regional endpoints and reviewed IDs; billing never falls back.

### Search and secrets
Search requires provider and model switches plus backend policy. Keep preferences editable when off. [failure recovery](flower-failure-recovery.md). Mask stored keys with fixed dots. Null removes, blank/omitted preserves. Refresh never selects models.

### DeepSeek Fetch
Fetch defaults to direct GET. Preserve explicit DeepSeek Fetch opt-in in the provider dialog independently of search. Describe HTML Preview neutrally.

## ChatGPT selection
Distinguish signed-in accounts from saved connections. Retain summary on sign-out. Remove only signed-out local registrations.

### Account selection and recovery
Account selection triggers neither OAuth nor save.

The host owns protected persistence, renewal and cancellation under the [account lifecycle](../ai/chatgpt-account-lifecycle.md#account-lifecycle) and [authentication contract](../ai/chatgpt-account-lifecycle.md#local-admission).

### Connection feedback and continuity
Group identity, guidance and actions in shared localized Desktop/Env styles. Refresh known accounts in place.

# Boundaries

Deep-link exact provider/model. Hide portals with host/category but retain draft until explicit close. Fence discovery/save results on disposal or revocation.

Brand grouping preserves both serialized catalog types and Floret storage. Removing a local registration preserves the OpenAI account and provider configuration.

# Evidence

- redeven:internal/flower_ui/src/settings/FlowerProviderDialog.tsx
- redeven:internal/envapp/ui_src/src/ui/pages/settings/FlowerProviderDialog.test.tsx
