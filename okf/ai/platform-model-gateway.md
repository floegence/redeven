---
type: Architecture
title: Authorized platform model gateway
tags: [ai, platform, gateway, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Redeven discovers authorized models via trusted control-channel lease/origin; Runtime never receives platform Provider keys. Floret owns execution/tools/history/recovery; platform Edge admission/binding/reservations/accounting. A removed model stays unavailable instead of silently switching an existing thread.

# Contract

## Catalog and model selection
Renew the lease for session catalog access. Project models per request outside editable provider profiles.

## Execution and trust
Use only authoritative session origin and lease. See [selection](../ui/flower-model-navigation.md) and [persistence](flower-storage-ownership-and-migrations.md).

# Boundaries

Exclude LiteLLM configuration, master keys, billing and private deployment selection from public Runtime. Local profiles cannot authorize provider-account file references or unsupported hosted tools. Preferences require live authorization.

# Evidence

- `redeven:internal/ai/platform_catalog.go`
- `redeven:internal/ai/floret_provider.go`
