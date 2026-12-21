---
type: Architecture
title: Authorized platform model gateway
tags: [ai, platform, gateway, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Discover authorized models via trusted control-channel lease/origin without exposing platform Provider keys to Runtime. Floret owns execution, tools, history and recovery. Edge owns admission, binding, reservations and accounting. Never substitute removed models.

# Contract

## Catalog and model selection
Renew the lease for catalog reads. Project per request outside editable profiles.

## Execution and trust
Use only authoritative session origin and lease. See [selection](../ui/flower-model-navigation.md) and [persistence](flower-storage-ownership-and-migrations.md).

# Boundaries

Public Runtime excludes LiteLLM config, master keys, billing and private deployment selection. Local profiles cannot authorize provider-account file refs or unsupported hosted tools. Preferences need live authorization.

# Evidence

- `redeven:internal/ai/platform_catalog.go`
- `redeven:internal/ai/floret_provider.go`
