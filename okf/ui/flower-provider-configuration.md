---
type: UI Contract
title: Redi provider setup and account selection
tags: [ai, flower, settings, authentication]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Provider dialogs separate access methods, keys, accounts and model selection. Use short names and access labels. Explain keys, quotas and saved methods in the access tooltip. Explain model limits in the model tooltip. Icon links open official guidance.

# Contract

## Provider configuration
### Connection setup
OpenAI supports keys or verified local ChatGPT accounts. Keep flat endpoints and permissions.

Warn inline at 0 < context < 50,000 tokens. Hover/focus/tap reveals advice without reflow or blocking save.

Group identity, context/output and capabilities responsively. Usable input equals context × effective percentage (default 95%), independent of max output. Persist on save.

### Kimi
Separate API and Kimi Code key/endpoint/model drafts under Kimi. Clear on close. Fence discovery on switch. Label fixed saved methods. Service changes add a connection, retaining IDs, aliases, selection and history.

Keep Code regional endpoints and reviewed IDs. No billing fallback.

### Search and secrets
Require provider/model switches and backend policy for search. Allow editing while off. See [failure recovery](flower-failure-recovery.md). Mask keys with fixed dots. Null removes, blank/omitted preserves. Refresh never selects models.

### DeepSeek Fetch
Use direct GET by default. Keep DeepSeek Fetch opt-in independent of search. Describe HTML Preview neutrally.

## ChatGPT selection
Separate signed-in accounts from saved connections. Retain sign-out summary. Remove only signed-out local registrations.

### Account selection and recovery
Selection triggers neither OAuth nor save.

Host protects persistence, renewal and cancellation per [account lifecycle](../ai/chatgpt-account-lifecycle.md#account-lifecycle) and [authentication contract](../ai/chatgpt-account-lifecycle.md#local-admission).

### Connection feedback and continuity
Share localized Desktop/Env identity, guidance and actions. Refresh accounts in place.

# Boundaries

Deep-link exact provider/model. Hide portals with host/category. Retain drafts until close. Fence discovery/save on disposal or revocation.

Brand grouping preserves catalog types and Floret storage. Local removal preserves OpenAI account and provider configuration.

# Evidence

- redeven:internal/flower_ui/src/settings/FlowerProviderDialog.tsx
- redeven:internal/envapp/ui_src/src/ui/pages/settings/FlowerProviderDialog.test.tsx
